// Keep Supabase access behind one small REST adapter so the static app needs no build step.
"use strict";

(function () {
  const config = window.OPEN_CATCH_SUPABASE || {};
  const projectUrl = typeof config.url === "string" ? config.url.trim().replace(/\/+$/, "") : "";
  const anonKey = typeof config.anonKey === "string" ? config.anonKey.trim() : "";
  const configured = Boolean(projectUrl && anonKey);
  const apiUrl = `${projectUrl}/rest/v1`;

  function mapShop(row) {
    return {
      id: row.id,
      name: row.name,
      address: row.address,
      open24Hours: row.open_24_hours,
      machineCount: row.machine_count,
      products: row.products,
      electronicPayment: row.electronic_payment,
      tags: row.tags || [],
      photos: row.photos || []
    };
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

    const response = await fetch(`${apiUrl}/${path}`, {
      method: options?.method || "GET",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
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
    return {
      id: shop.id,
      name: shop.name,
      address: shop.address,
      open_24_hours: shop.open24Hours,
      machine_count: shop.machineCount,
      products: shop.products,
      electronic_payment: shop.electronicPayment,
      tags: shop.tags || [],
      photos: shop.photos || []
    };
  }

  async function loadPublicData() {
    const [shopRows, reactionRows, providerRows] = await Promise.all([
      request("shops?select=*&order=created_at.desc"),
      request("shop_reactions?select=*&order=shop_id.asc"),
      request("maintenance_providers?select=*&order=created_at.desc")
    ]);
    return {
      shops: shopRows.map(mapShop),
      reactions: reactionRows.map((row) => ({
        shopId: row.shop_id,
        likes: row.likes,
        dislikes: row.dislikes
      })),
      providers: providerRows.map(mapProvider)
    };
  }

  async function insertShop(shop) {
    await request("shops", {
      method: "POST",
      body: shopRow(shop),
      prefer: "return=minimal"
    });
  }

  async function importShops(importedShops) {
    for (let index = 0; index < importedShops.length; index += 5) {
      const batch = importedShops.slice(index, index + 5).map(shopRow);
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

  window.OpenCatchCloud = {
    configured,
    loadPublicData,
    insertShop,
    importShops,
    recordReaction,
    insertProvider,
    insertMaintenanceRequest,
    insertAdvertisement
  };
})();
