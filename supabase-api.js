// Keep Supabase access behind one small REST adapter so the static app needs no build step.
"use strict";

(function () {
  const config = window.OPEN_CATCH_SUPABASE || {};
  const projectUrl = typeof config.url === "string" ? config.url.trim().replace(/\/+$/, "") : "";
  const anonKey = typeof config.anonKey === "string" ? config.anonKey.trim() : "";
  const configured = Boolean(projectUrl && anonKey);
  const apiUrl = `${projectUrl}/rest/v1`;
  const authUrl = `${projectUrl}/auth/v1`;
  const sessionKey = "opencatch-supabase-session";
  let session = null;
  try {
    session = JSON.parse(localStorage.getItem(sessionKey) || "null");
  } catch {
    session = null;
  }

  function saveSession(nextSession) {
    if (nextSession?.expires_in && !nextSession.expires_at) {
      nextSession = {
        ...nextSession,
        expires_at: Math.floor(Date.now() / 1000) + nextSession.expires_in
      };
    }
    session = nextSession;
    if (session?.access_token) localStorage.setItem(sessionKey, JSON.stringify(session));
    else localStorage.removeItem(sessionKey);
  }

  function authRedirectTo() {
    if (["http:", "https:"].includes(window.location.protocol)) {
      const redirectUrl = new URL(window.location.href);
      redirectUrl.search = "";
      redirectUrl.hash = "";
      return redirectUrl.toString();
    }
    return typeof config.authRedirectUrl === "string" && config.authRedirectUrl.trim()
      ? config.authRedirectUrl.trim()
      : "https://yuitleung2.github.io/opencatch/";
  }

  function authPathWithRedirect(path) {
    const redirectTo = authRedirectTo();
    return redirectTo ? `${path}?redirect_to=${encodeURIComponent(redirectTo)}` : path;
  }

  function mapShop(row) {
    const machineCount = row.machine_count == null ? null : Number(row.machine_count);
    const machineCountRange = row.machine_count_range || (machineCount === null ? null : (
      machineCount < 5 ? "under-5" :
      machineCount <= 10 ? "5-10" :
      machineCount <= 20 ? "10-20" :
      machineCount <= 30 ? "20-30" : "30-plus"
    ));
    const machineTypes = Array.isArray(row.machine_types) && row.machine_types.length
      ? row.machine_types
      : [
          row.big_machine_count > 0 ? "big" : null,
          row.standard_machine_count > 0 ? "standard" : null,
          row.mini_machine_count > 0 ? "mini" : null
        ].filter(Boolean);
    return {
      id: row.id,
      name: row.name,
      address: row.address,
      latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
      longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
      open24Hours: row.open_24_hours,
      machineCount,
      machineCountRange,
      machineTypes,
      bigMachineCount: row.big_machine_count,
      standardMachineCount: row.standard_machine_count,
      miniMachineCount: row.mini_machine_count,
      products: row.products,
      sourceNotes: row.source_notes || "",
      hasStaff: typeof row.has_staff === "boolean" ? row.has_staff : null,
      electronicPayment: row.electronic_payment,
      operatorType: row.operator_type,
      facebookAccount: row.facebook_account || "",
      instagramAccount: row.instagram_account || "",
      chargerRentalAvailable: row.charger_rental_available,
      tags: row.tags || [],
      photos: row.photos || [],
      status: row.status || "approved",
      submittedBy: row.submitted_by
    };
  }

  function mapTradeListing(row) {
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      wantedItem: row.wanted_item,
      contact: row.contact,
      listingMode: row.listing_mode || "trade",
      price: row.price === null || row.price === undefined ? null : Number(row.price),
      photos: row.photos || [],
      status: row.status,
      createdBy: row.created_by,
      createdAt: row.created_at
    };
  }

  function mapProfile(row, email) {
    return {
      id: row.id,
      email,
      role: row.role,
      profileType: row.profile_type || "regular_user",
      displayName: row.display_name || "",
      contact: row.contact || "",
      showContact: Boolean(row.show_contact),
      favoritesPublic: Boolean(row.favorites_public),
      favoritesShareToken: row.favorites_share_token
    };
  }

  function mapMachineListing(row) {
    return {
      id: row.id,
      name: row.name,
      machineType: row.machine_type,
      location: row.location,
      products: row.products,
      contact: row.contact,
      status: row.status,
      submittedBy: row.submitted_by,
      createdAt: row.created_at
    };
  }

  async function refreshSessionIfNeeded() {
    if (!session?.refresh_token || !session.expires_at || session.expires_at * 1000 > Date.now() + 30000) return;
    const refreshed = await authRequest("/token?grant_type=refresh_token", {
      method: "POST",
      body: { refresh_token: session.refresh_token }
    });
    saveSession({ ...refreshed, profile: session.profile });
  }

  async function authRequest(path, options) {
    if (!configured) {
      throw new Error("請先在 supabase-config.js 設定 Supabase Project URL 及公開 anon key。");
    }
    const response = await fetch(`${authUrl}${path}`, {
      method: options?.method || "GET",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${session?.access_token || anonKey}`,
        "Content-Type": "application/json"
      },
      ...(options?.body ? { body: JSON.stringify(options.body) } : {})
    });
    const text = await response.text();
    let result = null;
    if (text) {
      try {
        result = JSON.parse(text);
      } catch {
        throw new Error("Supabase 回傳了無法讀取的登入資料。");
      }
    }
    if (!response.ok) {
      const detail = result && typeof result.message === "string" ? result.message : response.statusText;
      throw new Error(`Supabase 登入錯誤（${response.status}）：${detail || "請檢查電子郵件及密碼。"}`);
    }
    return result;
  }

  async function usernameLogin(identifier, password) {
    const response = await fetch(`${projectUrl}/functions/v1/username-login`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ identifier, password })
    });
    const text = await response.text();
    let result = null;
    if (text) {
      try {
        result = JSON.parse(text);
      } catch {
        throw new Error("Username sign-in returned unreadable data.");
      }
    }
    if (!response.ok) {
      const detail = result && typeof result.error === "string" ? result.error : response.statusText;
      throw new Error(`Sign-in failed (${response.status}): ${detail || "Check the username login setup."}`);
    }
    return result;
  }

  function mapProvider(row) {
    return {
      id: row.id,
      name: row.name,
      services: row.services,
      serviceArea: row.service_area,
      contact: row.contact
    };
  }

  async function request(path, options) {
    if (!configured) {
      throw new Error("請先在 supabase-config.js 設定 Supabase Project URL 及公開 anon key。");
    }

    await refreshSessionIfNeeded();
    const response = await fetch(`${apiUrl}/${path}`, {
      method: options?.method || "GET",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${session?.access_token || anonKey}`,
        Accept: "application/json",
        ...(options?.body ? { "Content-Type": "application/json" } : {}),
        ...(options?.prefer ? { Prefer: options.prefer } : {})
      },
      ...(options?.body ? { body: JSON.stringify(options.body) } : {})
    });
    const text = await response.text();
    let result = null;
    if (text) {
      try {
        result = JSON.parse(text);
      } catch {
        throw new Error("Supabase 回傳了無法讀取的資料。");
      }
    }

    if (!response.ok) {
      const detail = result && typeof result.message === "string" ? result.message : response.statusText;
      throw new Error(`Supabase 資料庫錯誤（${response.status}）：${detail || "請檢查 API key、資料表及 RLS 設定。"}`);
    }
    return result;
  }

  function shopRow(shop) {
    // Older JSON files have exact counts but no range or selected machine types.
    const machineCountRange = shop.machineCountRange || (shop.machineCount == null ? null : (
      shop.machineCount < 5 ? "under-5" :
      shop.machineCount <= 10 ? "5-10" :
      shop.machineCount <= 20 ? "10-20" :
      shop.machineCount <= 30 ? "20-30" : "30-plus"
    ));
    const machineTypes = shop.machineTypes || [
      shop.bigMachineCount > 0 ? "big" : null,
      shop.standardMachineCount > 0 ? "standard" : null,
      shop.miniMachineCount > 0 ? "mini" : null
    ].filter(Boolean);
    return {
      id: shop.id,
      name: shop.name,
      address: shop.address,
      // Location coordinates power local distance sorting and map links.
      latitude: shop.latitude ?? null,
      longitude: shop.longitude ?? null,
      open_24_hours: shop.open24Hours,
      machine_count: shop.machineCount,
      machine_count_range: machineCountRange,
      machine_types: machineTypes,
      big_machine_count: shop.bigMachineCount ?? null,
      standard_machine_count: shop.standardMachineCount ?? null,
      mini_machine_count: shop.miniMachineCount ?? null,
      products: shop.products || "",
      source_notes: shop.sourceNotes || "",
      has_staff: typeof shop.hasStaff === "boolean" ? shop.hasStaff : null,
      electronic_payment: shop.electronicPayment,
      operator_type: shop.operatorType || null,
      facebook_account: shop.facebookAccount || "",
      instagram_account: shop.instagramAccount || "",
      charger_rental_available: shop.chargerRentalAvailable ?? null,
      tags: shop.tags || [],
      photos: shop.photos || [],
      status: shop.status || "approved",
      submitted_by: shop.submittedBy || null
    };
  }

  async function loadPublicData() {
    const [shopRows, reactionRows, providerRows, tradeRows, machineRows, profileRows] = await Promise.all([
      request("shops?select=*&order=created_at.desc"),
      request("shop_reactions?select=*&order=shop_id.asc"),
      request("maintenance_providers?select=*&order=created_at.desc"),
      request("trade_listings?select=*&order=created_at.desc"),
      request("machine_listings?select=*&order=created_at.desc"),
      request("public_profiles?select=id,display_name,profile_type,public_contact")
    ]);
    const profiles = new Map(profileRows.map((row) => [row.id, row]));
    return {
      shops: shopRows.map(mapShop),
      reactions: reactionRows.map((row) => ({
        shopId: row.shop_id,
        likes: row.likes,
        dislikes: row.dislikes
      })),
      providers: providerRows.map(mapProvider),
      trades: tradeRows.map((row) => {
        const listing = mapTradeListing(row);
        const profile = profiles.get(row.created_by);
        return {
          ...listing,
          sellerName: profile?.display_name || "",
          sellerProfileType: profile?.profile_type || "regular_user",
          sellerContact: profile?.public_contact || ""
        };
      }),
      machines: machineRows.map(mapMachineListing)
    };
  }

  async function insertShop(shop) {
    if (!session?.user?.id) throw new Error("請先登入才能提交店舖資料。");
    await request("shops", {
      method: "POST",
      body: shopRow({
        ...shop,
        status: session.profile?.role === "admin" ? "approved" : "pending",
        submittedBy: session.profile?.role === "admin" ? null : session.user.id
      }),
      prefer: "return=minimal"
    });
  }

  async function updateShop(shop) {
    if (!session?.user?.id) throw new Error("請先登入才能修改店舖資料。");
    const isAdmin = session.profile?.role === "admin";
    await request(`shops?id=eq.${encodeURIComponent(shop.id)}`, {
      method: "PATCH",
      body: shopRow({
        ...shop,
        status: isAdmin ? shop.status || "approved" : "pending",
        submittedBy: isAdmin ? shop.submittedBy : session.user.id
      }),
      prefer: "return=minimal"
    });
  }

  async function importShops(importedShops) {
    if (session?.profile?.role !== "admin") throw new Error("只有管理員可以匯入店舖資料。");
    for (let index = 0; index < importedShops.length; index += 5) {
      const batch = importedShops.slice(index, index + 5).map((shop) =>
        shopRow({ ...shop, status: shop.status === "pending" ? "pending" : "approved", submittedBy: null })
      );
      await request("shops?on_conflict=id", {
        method: "POST",
        body: batch,
        prefer: "resolution=ignore-duplicates,return=minimal"
      });
    }
  }

  async function recordReaction(shopId, reaction) {
    const rows = await request("rpc/record_shop_reaction", {
      method: "POST",
      body: { p_shop_id: shopId, p_vote: reaction }
    });
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (!row) throw new Error("Supabase 未回傳更新後的投票數。");
    return { shopId: row.shop_id, likes: row.likes, dislikes: row.dislikes };
  }

  async function insertProvider(provider) {
    const rows = await request("maintenance_providers", {
      method: "POST",
      body: {
        id: provider.id,
        name: provider.name,
        services: provider.services,
        service_area: provider.serviceArea,
        contact: provider.contact
      },
      prefer: "return=representation"
    });
    return mapProvider(rows[0]);
  }

  async function insertMaintenanceRequest(maintenanceRequest) {
    await request("maintenance_requests", {
      method: "POST",
      body: {
        id: maintenanceRequest.id,
        title: maintenanceRequest.title,
        location: maintenanceRequest.location,
        description: maintenanceRequest.description,
        contact: maintenanceRequest.contact
      },
      prefer: "return=minimal"
    });
    return maintenanceRequest;
  }

  async function insertAdvertisement(advertisement) {
    await request("advertisements", {
      method: "POST",
      body: {
        id: advertisement.id,
        type: advertisement.type,
        title: advertisement.title,
        description: advertisement.description,
        contact: advertisement.contact
      },
      prefer: "return=minimal"
    });
    return advertisement;
  }

  async function signUp(email, password, username) {
    const result = await authRequest(authPathWithRedirect("/signup"), {
      method: "POST",
      body: { email, password, data: { username: username.toLowerCase() } }
    });
    if (result.access_token) saveSession(result);
    return result;
  }

  async function resendConfirmation(email) {
    return authRequest(authPathWithRedirect("/resend"), {
      method: "POST",
      body: { type: "signup", email }
    });
  }

  async function signIn(identifier, password) {
    const result = identifier.includes("@")
      ? await authRequest("/token?grant_type=password", {
        method: "POST",
        body: { email: identifier, password }
      })
      : await usernameLogin(identifier, password);
    saveSession(result);
    return result;
  }

  async function signOut() {
    try {
      if (session?.access_token) await authRequest("/logout", { method: "POST" });
    } finally {
      saveSession(null);
    }
  }

  function clearSession() {
    saveSession(null);
  }

  async function getProfile() {
    if (!session?.user?.id) return null;
    await refreshSessionIfNeeded();
    const rows = await request(
      `profiles?select=id,role,profile_type,display_name,contact,show_contact,favorites_public,favorites_share_token&id=eq.${encodeURIComponent(session.user.id)}`
    );
    if (!rows[0]) throw new Error("找不到使用者角色資料，請重新登入或聯絡管理員。");
    session.profile = { role: rows[0].role };
    saveSession(session);
    return mapProfile(rows[0], session.user.email);
  }

  async function restoreSession() {
    if (!session?.access_token) return null;
    await refreshSessionIfNeeded();
    return getProfile();
  }

  async function insertTradeListing(listing) {
    if (!session?.user?.id) throw new Error("請先登入才能刊登交易商品。");
    const rows = await request("trade_listings", {
      method: "POST",
      body: {
        id: listing.id,
        title: listing.title,
        description: listing.description,
        wanted_item: listing.wantedItem,
        contact: "",
        listing_mode: listing.listingMode,
        price: listing.price,
        photos: listing.photos || [],
        created_by: session.user.id
      },
      prefer: "return=representation"
    });
    return mapTradeListing(rows[0]);
  }

  async function updateProfile(profile) {
    if (!session?.user?.id) throw new Error("請先登入才能更新個人資料。");
    const rows = await request(`profiles?id=eq.${encodeURIComponent(session.user.id)}`, {
      method: "PATCH",
      body: {
        profile_type: profile.profileType,
        display_name: profile.displayName,
        contact: profile.contact,
        show_contact: profile.showContact,
        favorites_public: profile.favoritesPublic
      },
      prefer: "return=representation"
    });
    if (!rows[0]) throw new Error("個人資料未能更新，請重新登入後再試。");
    session.profile = { role: rows[0].role };
    saveSession(session);
    return mapProfile(rows[0], session.user.email);
  }

  async function loadFavorites() {
    if (!session?.user?.id) throw new Error("請先登入才能查看收藏清單。");
    const rows = await request(
      `user_favorites?select=target_type,target_id&user_id=eq.${encodeURIComponent(session.user.id)}&order=created_at.desc`
    );
    return rows.map((row) => ({ targetType: row.target_type, targetId: row.target_id }));
  }

  async function setFavorite(targetType, targetId, shouldSave) {
    if (!session?.user?.id) throw new Error("請先登入才能儲存收藏。");
    if (!["shop", "machine"].includes(targetType) || typeof targetId !== "string" || !targetId) {
      throw new Error("收藏項目無效。");
    }

    const userId = encodeURIComponent(session.user.id);
    const type = encodeURIComponent(targetType);
    const id = encodeURIComponent(targetId);
    if (shouldSave) {
      await request(
        `user_favorites?on_conflict=user_id,target_type,target_id`,
        {
          method: "POST",
          body: { user_id: session.user.id, target_type: targetType, target_id: targetId },
          prefer: "resolution=ignore-duplicates,return=minimal"
        }
      );
      return;
    }
    await request(
      `user_favorites?user_id=eq.${userId}&target_type=eq.${type}&target_id=eq.${id}`,
      { method: "DELETE", prefer: "return=minimal" }
    );
  }

  async function loadSharedFavorites(shareToken) {
    const rows = await request("rpc/get_shared_favorites", {
      method: "POST",
      body: { p_share_token: shareToken }
    });
    if (!rows.length) throw new Error("favorites.private");
    return {
      displayName: rows[0].display_name || "",
      favorites: rows
        .filter((row) => row.target_type && row.target_id)
        .map((row) => ({ targetType: row.target_type, targetId: row.target_id }))
    };
  }

  async function loadMessages() {
    if (!session?.user?.id) throw new Error("請先登入才能查看站內訊息。");
    const userId = encodeURIComponent(session.user.id);
    const [received, sent] = await Promise.all([
      request(`messages?select=*&recipient_id=eq.${userId}&order=created_at.desc`),
      request(`messages?select=*&sender_id=eq.${userId}&order=created_at.desc`)
    ]);
    const messages = [...received, ...sent].sort((a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    if (!messages.length) return [];

    const profileIds = [...new Set(messages.flatMap((message) => [message.sender_id, message.recipient_id]))];
    const listingIds = [...new Set(messages.map((message) => message.listing_id))];
    const profileFilter = profileIds.map(encodeURIComponent).join(",");
    const listingFilter = listingIds.map((id) => encodeURIComponent(id)).join(",");
    const [profileRows, listingRows] = await Promise.all([
      request(`public_profiles?select=id,display_name&id=in.(${profileFilter})`),
      request(`trade_listings?select=id,title&id=in.(${listingFilter})`)
    ]);
    const profiles = new Map(profileRows.map((profile) => [profile.id, profile]));
    const listings = new Map(listingRows.map((listing) => [listing.id, listing]));
    return messages.map((message) => ({
      id: message.id,
      listingId: message.listing_id,
      listingTitle: listings.get(message.listing_id)?.title || "",
      senderId: message.sender_id,
      senderName: profiles.get(message.sender_id)?.display_name || "",
      recipientId: message.recipient_id,
      recipientName: profiles.get(message.recipient_id)?.display_name || "",
      body: message.body,
      readAt: message.read_at,
      createdAt: message.created_at
    }));
  }

  async function sendMessage(listingId, recipientId, body) {
    if (!session?.user?.id) throw new Error("請先登入才能傳送訊息。");
    const rows = await request("messages", {
      method: "POST",
      body: {
        listing_id: listingId,
        sender_id: session.user.id,
        recipient_id: recipientId,
        body
      },
      prefer: "return=representation"
    });
    if (!rows[0]) throw new Error("訊息未能傳送，請稍後再試。");
    return rows[0];
  }

  async function markMessageRead(messageId) {
    if (!session?.user?.id) throw new Error("請先登入才能更新訊息狀態。");
    await request(`messages?id=eq.${encodeURIComponent(messageId)}&recipient_id=eq.${encodeURIComponent(session.user.id)}`, {
      method: "PATCH",
      body: { read_at: new Date().toISOString() },
      prefer: "return=minimal"
    });
  }

  async function insertMachineListing(listing) {
    if (!session?.user?.id) throw new Error("請先登入才能提交機台資料。");
    const rows = await request("machine_listings", {
      method: "POST",
      body: {
        id: listing.id,
        name: listing.name,
        machine_type: listing.machineType,
        location: listing.location,
        products: listing.products,
        contact: listing.contact,
        status: "pending",
        submitted_by: session.user.id
      },
      prefer: "return=representation"
    });
    return mapMachineListing(rows[0]);
  }

  async function loadAdminData() {
    const [shops, providers, requests, ads, machines] = await Promise.all([
      request("shops?select=*&order=created_at.desc"),
      request("maintenance_providers?select=*&order=created_at.desc"),
      request("maintenance_requests?select=*&order=created_at.desc"),
      request("advertisements?select=*&order=created_at.desc"),
      request("machine_listings?select=*&order=created_at.desc")
    ]);
    return {
      shops: shops.map(mapShop),
      providers: providers.map(mapProvider),
      requests: requests.map((row) => ({
        id: row.id, title: row.title, location: row.location,
        description: row.description, contact: row.contact, createdAt: row.created_at
      })),
      advertisements: ads.map((row) => ({
        id: row.id, type: row.type, title: row.title, description: row.description,
        contact: row.contact, status: row.status, createdAt: row.created_at
      })),
      machines: machines.map(mapMachineListing)
    };
  }

  async function moderateShop(shopId, status) {
    if (!["approved", "rejected"].includes(status)) throw new Error("無效的審核狀態。");
    await request(`shops?id=eq.${encodeURIComponent(shopId)}`, {
      method: "PATCH", body: { status }, prefer: "return=minimal"
    });
  }

  async function deleteShop(shopId) {
    await request(`shops?id=eq.${encodeURIComponent(shopId)}`, {
      method: "DELETE", prefer: "return=minimal"
    });
  }

  async function deleteTradeListing(listingId) {
    await request(`trade_listings?id=eq.${encodeURIComponent(listingId)}`, {
      method: "DELETE", prefer: "return=minimal"
    });
  }

  async function moderateAdvertisement(id, status) {
    if (!["approved", "rejected"].includes(status)) throw new Error("無效的審核狀態。");
    await request(`advertisements?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH", body: { status }, prefer: "return=minimal"
    });
  }

  async function moderateMachineListing(id, status) {
    if (!["approved", "rejected"].includes(status)) throw new Error("無效的審核狀態。");
    await request(`machine_listings?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH", body: { status }, prefer: "return=minimal"
    });
  }

  async function deleteMaintenanceRequest(id) {
    await request(`maintenance_requests?id=eq.${encodeURIComponent(id)}`, {
      method: "DELETE", prefer: "return=minimal"
    });
  }

  async function deleteProvider(id) {
    await request(`maintenance_providers?id=eq.${encodeURIComponent(id)}`, {
      method: "DELETE", prefer: "return=minimal"
    });
  }

  async function deleteAdvertisement(id) {
    await request(`advertisements?id=eq.${encodeURIComponent(id)}`, {
      method: "DELETE", prefer: "return=minimal"
    });
  }

  async function deleteMachineListing(id) {
    await request(`machine_listings?id=eq.${encodeURIComponent(id)}`, {
      method: "DELETE", prefer: "return=minimal"
    });
  }

  window.OpenCatchCloud = {
    configured,
    loadPublicData,
    restoreSession,
    signUp,
    resendConfirmation,
    signIn,
    signOut,
    clearSession,
    getProfile,
    updateProfile,
    loadFavorites,
    setFavorite,
    loadSharedFavorites,
    insertShop,
    updateShop,
    importShops,
    recordReaction,
    insertProvider,
    insertMaintenanceRequest,
    insertAdvertisement,
    insertTradeListing,
    loadMessages,
    sendMessage,
    markMessageRead,
    insertMachineListing,
    loadAdminData,
    moderateShop,
    deleteShop,
    deleteTradeListing,
    moderateAdvertisement,
    moderateMachineListing,
    deleteMaintenanceRequest,
    deleteProvider,
    deleteAdvertisement,
    deleteMachineListing
  };
})();
