// Manage the shop directory through Supabase when configured, with JSON files as a fallback.
"use strict";

const t = window.OpenCatchI18n.t;
const stores = {
  shops: { fileName: "shops.json", handle: null },
  reactions: { fileName: "reactions.json", handle: null },
  maintenance: { fileName: "maintenance.json", handle: null },
  advertisements: { fileName: "advertisements.json", handle: null }
};

let shops = [];
let reactions = [];
let maintenance = { providers: [], requests: [] };
let advertisements = [];
let trades = [];
let machineListings = [];
let favorites = [];
let adminShops = [];
let currentUser = null;
const requestedFavoritesShareToken = new URLSearchParams(window.location.search).get("favorites");
const sharedFavoritesShareToken = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
  requestedFavoritesShareToken || ""
) ? requestedFavoritesShareToken : null;
let sharedFavorites = null;
let editingShop = null;
let profileFormDirty = false;
let inboxMessages = [];
let inboxRefreshInFlight = false;
let inboxRefreshRequested = false;
let adminData = { providers: [], requests: [], advertisements: [], machines: [] };
const storeStatuses = new Map();
const messageStatuses = new Map();
const cloudConfigured = Boolean(window.OpenCatchCloud?.configured);
let cloudReady = false;
let navigationSpaceObserversBound = false;
let nearbyLocation = null;

const shopProductOptions = [
  ["一番賞", "product.ichiban"],
  ["JellyCat", "product.jellycat"],
  ["Chiikawai", "product.chiikawai"],
  ["Pokeman Card", "product.pokemanCard"],
  ["陀螺", "product.spinningTop"],
  ["零食", "product.snacks"],
  ["電子產品", "product.electronics"],
  ["毛公仔", "product.plush"],
  ["Figures 盒", "product.figuresBox"]
];

const shopForm = document.querySelector("#shop-form");
const formStatus = document.querySelector("#form-status");
const photoInput = document.querySelector("#shop-photos");
const photoPreview = document.querySelector("#photo-preview");
const searchQuery = document.querySelector("#search-query");
const filterOpen = document.querySelector("#filter-open");
const filterPayment = document.querySelector("#filter-payment");
const filterMachines = document.querySelector("#filter-machines");
const filterTag = document.querySelector("#filter-tag");
const filterLocation = document.querySelector("#filter-location");
const filterRegion = document.querySelector("#filter-region");
const filterStaff = document.querySelector("#filter-staff");
const searchNearbyButton = document.querySelector("#search-nearby");
const clearNearbyButton = document.querySelector("#clear-nearby");
const locationSearchStatus = document.querySelector("#location-search-status");
const shopLocationStatus = document.querySelector("#shop-location-status");
const hotQuery = document.querySelector("#hot-query");
const hotTagFilter = document.querySelector("#hot-tag-filter");
const viewButtons = [...document.querySelectorAll(".side-nav-link")];
const appViews = [...document.querySelectorAll(".app-view")];
const authForm = document.querySelector("#auth-form");
const authStatus = document.querySelector("#auth-status");
const authIdentifier = document.querySelector("#auth-identifier");
const authEmail = document.querySelector("#auth-email");
const authUsername = document.querySelector("#auth-username");
const authSubmit = document.querySelector("#auth-submit");
const authModeToggle = document.querySelector("#auth-mode-toggle");
const authResend = document.querySelector("#auth-resend");
let authSignupMode = false;
const profileForm = document.querySelector("#profile-form");
const messageStatus = document.querySelector("#message-status");

const machineCountRanges = [
  ["under-5", "machineRange.under5"],
  ["5-10", "machineRange.5to10"],
  ["10-20", "machineRange.10to20"],
  ["20-30", "machineRange.20to30"],
  ["30-plus", "machineRange.30up"]
];
for (const [value, translationKey] of machineCountRanges) {
  const filterOption = document.createElement("option");
  filterOption.value = value;
  filterOption.dataset.i18n = translationKey;
  filterOption.textContent = t(translationKey);
  filterMachines.append(filterOption);
}

function machineCountRangeFromCount(count) {
  if (!Number.isInteger(count) || count < 1) return null;
  if (count < 5) return "under-5";
  if (count <= 10) return "5-10";
  if (count <= 20) return "10-20";
  if (count <= 30) return "20-30";
  return "30-plus";
}

function machineCountRangeLabel(shop) {
  const range = shop.machineCountRange || machineCountRangeFromCount(shop.machineCount);
  const translationKey = machineCountRanges.find(([value]) => value === range)?.[1];
  return translationKey ? t(translationKey) : t("machineRange.unknown");
}

function machineTypesForShop(shop) {
  // Infer legacy shop types while the JSON or Supabase migration keeps existing records compatible.
  if (Array.isArray(shop.machineTypes) && shop.machineTypes.length) return shop.machineTypes;
  const legacyTypes = [
    Number(shop.bigMachineCount) > 0 ? "big" : null,
    Number(shop.standardMachineCount) > 0 ? "standard" : null,
    Number(shop.miniMachineCount) > 0 ? "mini" : null
  ].filter(Boolean);
  return legacyTypes;
}

function splitProducts(products) {
  return String(products || "").split(/[,，、]/).map((product) => product.trim()).filter(Boolean);
}

function productLabel(product) {
  const option = shopProductOptions.find(([value]) => value === product);
  return option ? t(option[1]) : product;
}

function productSearchTerms(products) {
  const values = splitProducts(products);
  return [String(products || ""), ...values.map(productLabel)];
}

// Region matching uses known address terms only; ambiguous or incomplete addresses remain unclassified.
const regionAddressTerms = {
  "hong-kong": [
    "香港島", "港島", "hong kong island", "hk island", "中環", "上環", "西環", "西營盤",
    "堅尼地城", "金鐘", "灣仔", "銅鑼灣", "天后", "北角", "鰂魚涌", "太古", "西灣河",
    "筲箕灣", "柴灣", "小西灣", "香港仔", "鴨脷洲", "黃竹坑", "赤柱", "薄扶林", "跑馬地",
    "central", "sheung wan", "sai ying pun", "kennedy town", "admiralty", "wan chai",
    "causeway bay", "tin hau", "north point", "quarry bay", "taikoo", "sai wan ho",
    "shau kei wan", "chai wan", "aberdeen", "ap lei chau", "wong chuk hang", "stanley",
    "pok fu lam", "happy valley"
  ],
  "kowloon": [
    "九龍", "九龙", "kowloon", "尖沙咀", "佐敦", "油麻地", "旺角", "太子", "大角咀",
    "深水埗", "長沙灣", "荔枝角", "美孚", "石硤尾", "九龍塘", "何文田", "紅磡",
    "土瓜灣", "馬頭圍", "黃大仙", "鑽石山", "新蒲崗", "慈雲山", "樂富", "觀塘",
    "牛頭角", "九龍灣", "藍田", "油塘", "秀茂坪",
    "tsim sha tsui", "jordan", "yau ma tei", "mong kok", "prince edward", "tai kok tsui",
    "sham shui po", "cheung sha wan", "lai chi kok", "mei foo", "shek kip mei",
    "ho man tin", "hung hom", "to kwa wan", "wong tai sin", "diamond hill", "san po kong",
    "lok fu", "kwun tong", "ngau tau kok", "lam tin", "yau tong"
  ],
  "new-territories": [
    "新界", "new territories", "將軍澳", "坑口", "寶琳", "新都城", "調景嶺", "西貢", "沙田", "大圍",
    "馬鞍山", "火炭", "大埔", "粉嶺", "上水", "元朗", "天水圍", "屯門", "荃灣", "葵涌",
    "葵芳", "青衣", "荔景", "大嶼山", "東涌", "愉景灣", "長洲", "梅窩", "大澳", "離島",
    "tseung kwan o", "hang hau", "po lam", "metro city plaza", "tiu keng leng", "sai kung", "sha tin",
    "shatin", "tai wai", "ma on shan", "fo tan", "tai po", "fanling", "sheung shui",
    "yuen long", "tin shui wai", "tuen mun", "tsuen wan", "kwai chung", "kwai fong",
    "tsing yi", "lai king", "lantau", "tung chung", "discovery bay", "cheung chau",
    "mui wo", "tai o"
  ]
};

function regionForAddress(address) {
  const normalized = address.toLocaleLowerCase();
  const matchingRegions = Object.entries(regionAddressTerms)
    .filter(([, terms]) => terms.some((term) => {
      if (!/^[a-z ]+$/.test(term)) return normalized.includes(term);
      return new RegExp(`(^|[^a-z])${term.replace(/ /g, "\\s+")}(?=$|[^a-z])`).test(normalized);
    }))
    .map(([region]) => region);
  return matchingRegions.length === 1 ? matchingRegions[0] : null;
}

function hasShopCoordinates(shop) {
  return Number.isFinite(shop.latitude) && Number.isFinite(shop.longitude)
    && shop.latitude >= -90 && shop.latitude <= 90
    && shop.longitude >= -180 && shop.longitude <= 180;
}

function distanceInKilometers(from, to) {
  // Haversine ranks stored shop coordinates locally without sending location data to a third party.
  const toRadians = (degrees) => degrees * Math.PI / 180;
  const latitudeDifference = toRadians(to.latitude - from.latitude);
  const longitudeDifference = toRadians(to.longitude - from.longitude);
  const latitudeFrom = toRadians(from.latitude);
  const latitudeTo = toRadians(to.latitude);
  const haversine = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(latitudeFrom) * Math.cos(latitudeTo) * Math.sin(longitudeDifference / 2) ** 2;
  const clampedHaversine = Math.min(1, Math.max(0, haversine));
  return 6371 * 2 * Math.atan2(Math.sqrt(clampedHaversine), Math.sqrt(1 - clampedHaversine));
}

function googleMapsUrl(shop) {
  const query = hasShopCoordinates(shop)
    ? `${shop.latitude},${shop.longitude}`
    : shop.address;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function requestDeviceLocation(onSuccess, onError) {
  if (!navigator.geolocation) {
    onError("error.location.unsupported");
    return;
  }
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    const location = { latitude: coords.latitude, longitude: coords.longitude };
    if (!hasShopCoordinates(location)) {
      onError("error.location.unavailable");
      return;
    }
    onSuccess(location);
  }, (error) => {
    onError(error.code === 1
      ? "error.location.permission"
      : error.code === 3 ? "error.location.timeout" : "error.location.unavailable");
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
}


function setMessage(element, message, isError) {
  messageStatuses.set(element, { message, isError });
  element.textContent = localizedText(message);
  element.classList.toggle("error", Boolean(isError));
}

function localizedText(message) {
  return typeof message === "string" ? window.OpenCatchI18n.resolveText(message) : t(message.key, message.values);
}

function msg(key, values) {
  return { key, values };
}

function setAuthSignupMode(isSignup) {
  authSignupMode = isSignup;
  document.querySelector("#auth-identifier-field").hidden = isSignup;
  authIdentifier.disabled = isSignup;
  authIdentifier.required = !isSignup;
  document.querySelector("#auth-email-field").hidden = !isSignup;
  authEmail.disabled = !isSignup;
  authEmail.required = isSignup;
  document.querySelector("#auth-username-field").hidden = !isSignup;
  authUsername.disabled = !isSignup;
  authUsername.required = isSignup;
  authSubmit.dataset.authAction = isSignup ? "signup" : "signin";
  authSubmit.dataset.i18n = isSignup ? "auth.signup" : "auth.signin";
  authSubmit.textContent = t(authSubmit.dataset.i18n);
  authModeToggle.dataset.i18n = isSignup ? "auth.backToSignIn" : "auth.createAccount";
  authModeToggle.textContent = t(authModeToggle.dataset.i18n);
  authResend.hidden = isSignup;
  document.querySelector("#auth-password").autocomplete = isSignup ? "new-password" : "current-password";
}

function updateMobileNavigationSpace() {
  const root = document.documentElement;
  if (!window.matchMedia("(max-width: 800px)").matches) {
    root.style.removeProperty("--mobile-navigation-space");
    return;
  }
  const navigation = document.querySelector(".side-navigation");
  const bottom = Number.parseFloat(getComputedStyle(navigation).bottom) || 0;
  const clearance = 16;
  const reservedSpace = Math.ceil(navigation.getBoundingClientRect().height + bottom + clearance);
  root.style.setProperty("--mobile-navigation-space", `${reservedSpace}px`);
}

function scrollAppToTop() {
  if (window.matchMedia("(max-width: 800px)").matches) {
    document.querySelector(".page-layout").scrollTo({ top: 0, behavior: "smooth" });
  } else {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

function updateShopFormMode() {
  const isEditing = Boolean(editingShop);
  const title = document.querySelector("#add-title [data-i18n]");
  const titleKey = isEditing ? "shop.edit.title" : "add.title";
  title.dataset.i18n = titleKey;
  title.textContent = t(titleKey);
  const panel = document.querySelector("#shop-submission-panel");
  const ariaKey = isEditing ? "shop.edit.form.aria" : "add.form.aria";
  panel.dataset.i18nAria = ariaKey;
  panel.setAttribute("aria-label", t(ariaKey));
  const submitButton = shopForm.querySelector('button[type="submit"]');
  const submitKey = isEditing ? "shop.edit.submit" : "form.shop.submit";
  submitButton.dataset.i18n = submitKey;
  submitButton.textContent = t(submitKey);
  document.querySelector("#shop-edit-cancel").hidden = !isEditing;
  document.querySelector("#shop-edit-photo-note").hidden = !isEditing || !editingShop.photos?.length;
}

function beginShopEdit(shop) {
  editingShop = shop;
  shopForm.reset();
  document.querySelector("#shop-name").value = shop.name;
  document.querySelector("#shop-address").value = shop.address;
  document.querySelector("#open-24").value = typeof shop.open24Hours === "boolean" ? (shop.open24Hours ? "yes" : "no") : "";
  document.querySelector("#machine-count-range").value =
    shop.machineCountRange || machineCountRangeFromCount(shop.machineCount) || "";
  for (const checkbox of shopForm.querySelectorAll('input[name="machineTypes"]')) {
    checkbox.checked = machineTypesForShop(shop).includes(checkbox.value);
  }
  document.querySelector("#shop-latitude").value = Number.isFinite(shop.latitude) ? String(shop.latitude) : "";
  document.querySelector("#shop-longitude").value = Number.isFinite(shop.longitude) ? String(shop.longitude) : "";
  document.querySelector("#operator-type").value = shop.operatorType || "";
  document.querySelector("#shop-has-staff").value = typeof shop.hasStaff === "boolean"
    ? shop.hasStaff ? "yes" : "no" : "";
  const productParts = splitProducts(shop.products);
  for (const checkbox of shopForm.querySelectorAll('input[name="products"]')) {
    checkbox.checked = productParts.includes(checkbox.value);
  }
  document.querySelector("#shop-products-other").value = productParts
    .filter((product) => !shopProductOptions.some(([value]) => value === product))
    .join(", ");
  document.querySelector("#electronic-payment").value = typeof shop.electronicPayment === "boolean" ? (shop.electronicPayment ? "yes" : "no") : "";
  document.querySelector("#facebook-account").value = shop.facebookAccount || "";
  document.querySelector("#instagram-account").value = shop.instagramAccount || "";
  const chargerRentalValue = shop.chargerRentalAvailable;
  document.querySelector("#charger-rental").value = chargerRentalValue === null || chargerRentalValue === undefined
    ? "" : chargerRentalValue ? "yes" : "no";
  const knownTags = new Set(["人氣商品", "特別商品", "限時優惠"]);
  const shopTags = new Set(shop.tags || []);
  for (const checkbox of shopForm.querySelectorAll('input[name="shopTags"]')) {
    checkbox.checked = shopTags.has(checkbox.value);
  }
  document.querySelector("#custom-tags").value = (shop.tags || [])
    .filter((tag) => !knownTags.has(tag))
    .join(", ");
  renderPhotoPreview();
  updateShopFormMode();
  viewButtons.find((button) => button.dataset.viewTarget === "add").click();
}

function cancelShopEdit() {
  editingShop = null;
  shopForm.reset();
  renderPhotoPreview();
  updateShopFormMode();
  setMessage(formStatus, "", false);
}

function updateAccessUI() {
  const isAdmin = currentUser?.role === "admin";
  const isViewingSharedFavorites = Boolean(sharedFavoritesShareToken);
  document.querySelector("#account-panel").hidden = !cloudConfigured;
  authForm.hidden = Boolean(currentUser);
  document.querySelector("#account-details").hidden = !currentUser;
  document.querySelector("#account-identity").textContent = currentUser
    ? t("auth.signedIn", {
      email: currentUser.email,
      role: t(isAdmin ? "auth.role.admin" : "auth.role.user"),
      profileType: t(`profile.type.${currentUser.profileType === "shop_owner"
        ? "shopOwner"
        : currentUser.profileType === "machine_owner" ? "machineOwner" : "regularUser"}`)
    })
    : "";
  document.querySelector("#shop-submission-panel").hidden = cloudConfigured && !currentUser;
  document.querySelector("#shop-auth-required").hidden = !cloudConfigured || Boolean(currentUser);
  document.querySelector("#profile-workspace").hidden = !cloudConfigured || !currentUser || isViewingSharedFavorites;
  document.querySelector("#profile-auth-required").hidden =
    isViewingSharedFavorites || (cloudConfigured && Boolean(currentUser));
  document.querySelector("#shared-favorites-view").hidden = !isViewingSharedFavorites;
  document.querySelector("#favorites-share-panel").hidden = !currentUser?.favoritesPublic;
  document.querySelector("#profile-auth-required").textContent = t(
    cloudConfigured ? "profile.authRequired" : "profile.cloudRequired"
  );
  document.querySelector("#trade-submission-panel").hidden = !cloudConfigured || !currentUser;
  if (currentUser && !profileFormDirty) {
    document.querySelector("#profile-display-name").value = currentUser.displayName || "";
    document.querySelector("#profile-type").value = currentUser.profileType || "regular_user";
    document.querySelector("#profile-contact").value = currentUser.contact || "";
    document.querySelector("#profile-show-contact").checked = currentUser.showContact;
    document.querySelector("#profile-share-favorites").checked = currentUser.favoritesPublic;
  }
  document.querySelector("#machine-submission-panel").hidden = !cloudConfigured || !currentUser;
  document.querySelector("#machine-auth-required").hidden = cloudConfigured && Boolean(currentUser);
  document.querySelector("#machine-auth-required").textContent = t(
    cloudConfigured ? "machines.authRequired" : "machines.cloudRequired"
  );
  const activeView = appViews.find((view) => !view.hidden);
  for (const element of document.querySelectorAll("[data-admin-only]:not(.app-view)")) {
    element.hidden = cloudConfigured ? !isAdmin : false;
  }
  document.querySelector('[data-view-target="admin"]').hidden = !cloudConfigured || !isAdmin;
  if (!cloudConfigured || !isAdmin) {
    document.querySelector("#view-admin").hidden = true;
    document.querySelector("#view-advertising").hidden = true;
  }
  document.querySelector('[data-store-open="shops"]').hidden = cloudConfigured && !isAdmin;
  if (cloudConfigured && !isAdmin) {
    for (const panel of document.querySelectorAll('[data-maintenance-panel="request"], [data-maintenance-panel="provider"]')) {
      panel.hidden = true;
    }
    if (activeView?.dataset.adminOnly !== undefined || activeView?.id === "view-admin") {
      document.querySelector("#view-search").hidden = false;
      for (const view of appViews) {
        if (view.id !== "view-search") view.hidden = true;
      }
      for (const button of viewButtons) {
        const active = button.dataset.viewTarget === "search";
        button.classList.toggle("active", active);
        if (active) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
      }
    }
    updateMobileNavigationSpace();
  }

  if (!navigationSpaceObserversBound) {
    window.addEventListener("resize", updateMobileNavigationSpace);
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(updateMobileNavigationSpace).observe(document.querySelector(".side-navigation"));
    }
    navigationSpaceObserversBound = true;
  }
  updateMobileNavigationSpace();
}

function setStoreStatus(storeKey, title, description, connected) {
  storeStatuses.set(storeKey, { title, description, connected });
  if ((storeKey === "shops" || storeKey === "reactions")
    && ["status.store.error", "status.fileOpenError", "status.fileLoadError"].includes(title.key)) {
    document.querySelector(".sidebar-storage").open = true;
  }
  for (const panel of document.querySelectorAll(`[data-store-panel="${storeKey}"]`)) {
    panel.querySelector("[data-store-title]").textContent = localizedText(title);
    panel.querySelector("[data-store-description]").textContent = localizedText(description);
    panel.querySelector("[data-store-indicator]").classList.toggle("connected", connected);
    panel.classList.toggle("is-online", connected && title.key === "status.store.connected");
  }
}

function getUserFacingError(error, fallback) {
  if (/^Sign-in failed \(401\):/.test(error?.message || "")) {
    return t("auth.invalidCredentials");
  }
  if (/profiles_username_unique_idx|duplicate key.*username/i.test(error?.message || "")) {
    return t("auth.usernameTaken");
  }
  if (typeof error?.message === "string" && /[\u3400-\u9fff]/.test(error.message)) {
    return error.message;
  }
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    return t("error.permission");
  }
  if (error?.name === "NotFoundError") {
    return t("error.notFound");
  }
  return fallback;
}

function getStoreData(storeKey) {
  if (storeKey === "shops") return { version: 1, shops };
  if (storeKey === "reactions") return { version: 1, reactions };
  if (storeKey === "maintenance") return { version: 1, ...maintenance };
  return { version: 1, advertisements };
}

function parseJsonFile(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(t("error.json"));
  }
}

function parseStoreData(storeKey, text) {
  const parsed = parseJsonFile(text);
  if (!parsed || typeof parsed !== "object") {
    throw new Error(t("error.jsonShape"));
  }

  if (storeKey === "shops") {
    if (!Array.isArray(parsed.shops)) {
      throw new Error(t("error.shopRows"));
    }
    const validShops = parsed.shops.every((shop) =>
      shop &&
      typeof shop.id === "string" &&
      typeof shop.name === "string" &&
      typeof shop.address === "string" &&
      (shop.open24Hours === null || typeof shop.open24Hours === "boolean") &&
      (shop.machineCount === null || (Number.isInteger(shop.machineCount) && shop.machineCount >= 1)) &&
      (shop.machineCountRange == null || machineCountRanges.some(([value]) => value === shop.machineCountRange)) &&
      (shop.machineTypes === undefined || (Array.isArray(shop.machineTypes)
        && shop.machineTypes.length <= 3
        && shop.machineTypes.every((value) => ["big", "standard", "mini"].includes(value)))) &&
      ["bigMachineCount", "standardMachineCount", "miniMachineCount"].every((key) =>
        shop[key] === undefined || shop[key] === null ||
        (Number.isInteger(shop[key]) && shop[key] >= 0 && shop[key] <= 100)
      ) &&
      (shop.operatorType === undefined || shop.operatorType === null ||
        ["venue_operator_only", "venue_operator_and_machine_owner", "machine_owner_only"].includes(shop.operatorType)) &&
      (shop.facebookAccount === undefined || (typeof shop.facebookAccount === "string" && shop.facebookAccount.length <= 200)) &&
      (shop.instagramAccount === undefined || (typeof shop.instagramAccount === "string" && shop.instagramAccount.length <= 200)) &&
      (shop.chargerRentalAvailable === undefined || shop.chargerRentalAvailable === null || typeof shop.chargerRentalAvailable === "boolean") &&
      (shop.hasStaff === undefined || shop.hasStaff === null || typeof shop.hasStaff === "boolean") &&
      ((shop.latitude === undefined || shop.latitude === null) && (shop.longitude === undefined || shop.longitude === null)
        || Number.isFinite(shop.latitude) && shop.latitude >= -90 && shop.latitude <= 90
          && Number.isFinite(shop.longitude) && shop.longitude >= -180 && shop.longitude <= 180) &&
      (shop.products === undefined || typeof shop.products === "string") &&
      (shop.sourceNotes === undefined || (typeof shop.sourceNotes === "string" && shop.sourceNotes.length <= 1500)) &&
      (shop.status === undefined || ["approved", "pending", "rejected"].includes(shop.status)) &&
      (shop.electronicPayment === null || typeof shop.electronicPayment === "boolean") &&
      (shop.tags === undefined || (Array.isArray(shop.tags) && shop.tags.every((tag) => typeof tag === "string"))) &&
      (shop.photos === undefined || (
        Array.isArray(shop.photos) &&
        shop.photos.length <= 3 &&
        shop.photos.every((photo) =>
          photo &&
          typeof photo.name === "string" &&
          typeof photo.dataUrl === "string" &&
          photo.dataUrl.startsWith("data:image/jpeg;base64,")
        )
      ))
    );
    if (!validShops) {
      throw new Error(t("error.shopShape"));
    }
    return parsed.shops.map((shop) => ({
      ...shop,
      hasStaff: typeof shop.hasStaff === "boolean" ? shop.hasStaff : null,
      latitude: Number.isFinite(shop.latitude) ? shop.latitude : null,
      longitude: Number.isFinite(shop.longitude) ? shop.longitude : null,
      tags: shop.tags || [],
      photos: shop.photos || []
    }));
  }

  if (storeKey === "reactions") {
    if (!Array.isArray(parsed.reactions) || !parsed.reactions.every((reaction) =>
      reaction &&
      typeof reaction.shopId === "string" &&
      Number.isInteger(reaction.likes) &&
      reaction.likes >= 0 &&
      Number.isInteger(reaction.dislikes) &&
      reaction.dislikes >= 0
    )) {
      throw new Error(t("error.reactionShape"));
    }
    return parsed.reactions;
  }

  if (storeKey === "maintenance") {
    const validProviders = Array.isArray(parsed.providers) && parsed.providers.every((provider) =>
      provider &&
      typeof provider.id === "string" &&
      typeof provider.name === "string" &&
      typeof provider.services === "string" &&
      typeof provider.serviceArea === "string" &&
      typeof provider.contact === "string"
    );
    const validRequests = Array.isArray(parsed.requests) && parsed.requests.every((request) =>
      request &&
      typeof request.id === "string" &&
      typeof request.title === "string" &&
      typeof request.location === "string" &&
      typeof request.description === "string" &&
      typeof request.contact === "string" &&
      typeof request.createdAt === "string"
    );
    if (!validProviders || !validRequests) {
      throw new Error(t("error.maintenanceShape"));
    }
    return { providers: parsed.providers, requests: parsed.requests };
  }

  if (!Array.isArray(parsed.advertisements) || !parsed.advertisements.every((advertisement) =>
    advertisement &&
    typeof advertisement.id === "string" &&
    (advertisement.type === "shop" || advertisement.type === "machine") &&
    typeof advertisement.title === "string" &&
    typeof advertisement.description === "string" &&
    typeof advertisement.contact === "string" &&
    typeof advertisement.createdAt === "string" &&
    ["pending", "approved", "rejected"].includes(advertisement.status)
  )) {
    throw new Error(t("error.adShape"));
  }
  return parsed.advertisements;
}

function applyStoreData(storeKey, data) {
  if (storeKey === "shops") shops = data;
  else if (storeKey === "reactions") reactions = data;
  else if (storeKey === "maintenance") maintenance = data;
  else advertisements = data;
  renderAll();
}

function storeDescription(storeKey) {
  if (cloudConfigured) {
    if (storeKey === "shops") return msg("status.shop.cloudDescription");
    if (storeKey === "reactions") return msg("status.reaction.cloudDescription");
    if (storeKey === "maintenance") return msg("status.maintenance.cloudDescription");
    return msg("status.advertisement.cloudDescription");
  }
  if (storeKey === "shops") return msg("status.shop.fileDescription");
  if (storeKey === "reactions") return msg("status.reaction.localDescription");
  if (storeKey === "maintenance") return msg("status.maintenance.localDescription");
  return msg("status.advertisement.localDescription");
}

function serializeStore(data) {
  return JSON.stringify(data, null, 2);
}

function downloadStore(storeKey, data) {
  const blob = new Blob([serializeStore(data)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = stores[storeKey].fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function ensureWritePermission(handle) {
  if (typeof handle.requestPermission !== "function") return;
  const permission = await handle.requestPermission({ mode: "readwrite" });
  if (permission !== "granted") {
    throw new Error(t("error.permission"));
  }
}

async function saveStore(storeKey, data) {
  if (cloudConfigured) {
    if (!cloudReady) {
      throw new Error(t("status.cloudNotReady"));
    }

    if (storeKey === "shops") {
      const newShop = data.shops.find((shop) => !shops.some((existing) => existing.id === shop.id));
      if (!newShop) throw new Error(t("status.shopNotFound"));
      await window.OpenCatchCloud.insertShop(newShop);
      setStoreStatus(storeKey, msg("status.store.connected"), storeDescription(storeKey), true);
      return msg("status.shopSaved");
    }

    if (storeKey === "maintenance") {
      const newProvider = data.providers.find((provider) =>
        !maintenance.providers.some((existing) => existing.id === provider.id)
      );
      if (newProvider) {
        await window.OpenCatchCloud.insertProvider(newProvider);
        return msg("status.providerSaved");
      }

      const newRequest = data.requests.find((request) =>
        !maintenance.requests.some((existing) => existing.id === request.id)
      );
      if (newRequest) {
        await window.OpenCatchCloud.insertMaintenanceRequest(newRequest);
        return msg("status.requestSaved");
      }
      throw new Error(t("status.maintenanceNotFound"));
    }

    if (storeKey === "advertisements") {
      const newAdvertisement = data.advertisements.find((advertisement) =>
        !advertisements.some((existing) => existing.id === advertisement.id)
      );
      if (!newAdvertisement) throw new Error(t("status.adNotFound"));
      await window.OpenCatchCloud.insertAdvertisement(newAdvertisement);
      return msg("status.adSaved");
    }
  }

  const store = stores[storeKey];
  if (!store.handle && "showSaveFilePicker" in window && "showOpenFilePicker" in window) {
    store.handle = await window.showSaveFilePicker({
      suggestedName: store.fileName,
    types: [{ description: t("file.json"), accept: { "application/json": [".json"] } }]
    });
  }

  if (store.handle) {
    await ensureWritePermission(store.handle);
    const writable = await store.handle.createWritable();
    await writable.write(serializeStore(data));
    await writable.close();
    setStoreStatus(storeKey, msg("status.fileConnected", { name: store.handle.name }), storeDescription(storeKey), true);
    return msg("status.fileSave", { name: store.handle.name });
  }

  downloadStore(storeKey, data);
  setStoreStatus(
    storeKey,
    msg("status.fileDownloaded", { name: store.fileName }),
    msg("status.fileDownloadedDescription"),
    false
  );
  return msg("status.fileDownload", { name: store.fileName });
}

async function openStoreFile(storeKey) {
  if (cloudConfigured) {
    if (storeKey !== "shops") {
      throw new Error(t("status.importUnsupported"));
    }
    if (!cloudReady) {
      throw new Error(t("status.shopNotReady"));
    }
    if ("showOpenFilePicker" in window) {
      const [handle] = await window.showOpenFilePicker({
        multiple: false,
        types: [{ description: t("file.json"), accept: { "application/json": [".json"] } }]
      });
      await importShopsFile(await handle.getFile());
      return;
    }
    document.querySelector('[data-store-input="shops"]').click();
    return;
  }

  if ("showOpenFilePicker" in window) {
    const [handle] = await window.showOpenFilePicker({
      multiple: false,
      types: [{ description: t("file.json"), accept: { "application/json": [".json"] } }]
    });
    const file = await handle.getFile();
    const data = parseStoreData(storeKey, await file.text());
    stores[storeKey].handle = handle;
    applyStoreData(storeKey, data);
    setStoreStatus(storeKey, msg("status.fileConnected", { name: handle.name }), storeDescription(storeKey), true);
    return;
  }

  document.querySelector(`[data-store-input="${storeKey}"]`).click();
}

async function loadFallbackStore(storeKey, file) {
  if (cloudConfigured) {
    if (storeKey !== "shops" || !cloudReady) {
      throw new Error(t("status.importNotReady"));
    }
    await importShopsFile(file);
    return;
  }

  const data = parseStoreData(storeKey, await file.text());
  stores[storeKey].handle = null;
  applyStoreData(storeKey, data);
  setStoreStatus(storeKey, msg("status.fileLoaded", { name: file.name }), msg("status.fileLoadedDescription"), false);
}

async function importShopsFile(file) {
  const importedShops = parseStoreData("shops", await file.text());
  await window.OpenCatchCloud.importShops(importedShops);
  const cloudData = await window.OpenCatchCloud.loadPublicData();
  shops = cloudData.shops;
  reactions = cloudData.reactions;
  maintenance.providers = cloudData.providers;
  renderAll();
  setStoreStatus(
    "shops",
    msg("status.shopImportTitle"),
    msg("status.shopImportDescription", { count: importedShops.length }),
    true
  );
}

async function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error(t("error.photoRead")));
    });
    reader.addEventListener("error", () => reject(new Error(t("error.photoRead"))));
    reader.readAsDataURL(file);
  });
}

async function getSelectedPhotos(files) {
  const selectedFiles = [...files];
  if (selectedFiles.length > 3) {
    throw new Error(t("error.photoCount"));
  }

  const photos = [];
  for (const file of selectedFiles) {
    if (file.size > 2 * 1024 * 1024) {
      throw new Error(t("error.photoSize", { name: file.name }));
    }
    const signature = new Uint8Array(await file.slice(0, 3).arrayBuffer());
    if (!file.name.toLowerCase().match(/\.jpe?g$/) || signature[0] !== 0xff || signature[1] !== 0xd8 || signature[2] !== 0xff) {
      throw new Error(t("error.photoType", { name: file.name }));
    }
    photos.push({ name: file.name, dataUrl: await readFileAsDataUrl(file) });
  }
  return photos;
}

let previewUrls = [];
function renderPhotoPreview() {
  for (const url of previewUrls) URL.revokeObjectURL(url);
  previewUrls = [];
  photoPreview.replaceChildren();

  const files = [...photoInput.files];
  if (files.length > 3) {
    setMessage(formStatus, t("error.photoCount"), true);
    return;
  }
  for (const file of files) {
    const url = URL.createObjectURL(file);
    previewUrls.push(url);
    const image = document.createElement("img");
    image.src = url;
    image.alt = t("shop.photoSelected", { name: file.name });
    image.className = "photo-thumbnail";
    photoPreview.append(image);
  }
}

function makeTag(text, extraClass) {
  const tag = document.createElement("span");
  tag.className = `tag ${extraClass || ""}`.trim();
  tag.textContent = text;
  return tag;
}

function reactionCounts(shopId) {
  return reactions.find((reaction) => reaction.shopId === shopId) || { likes: 0, dislikes: 0 };
}

function translatedTag(tag) {
  const tagKeys = {
    "人氣商品": "tag.popular",
    "特別商品": "tag.special",
    "限時優惠": "tag.discount"
  };
  return tagKeys[tag] ? t(tagKeys[tag]) : tag;
}

function isFavorite(targetType, targetId) {
  return favorites.some((favorite) =>
    favorite.targetType === targetType && favorite.targetId === targetId
  );
}

function createFavoriteButton(targetType, targetId, statusElement) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button button-quiet favorite-button";
  if (!currentUser) {
    button.textContent = t("favorites.signInToSave");
    button.addEventListener("click", () => {
      viewButtons.find((navButton) => navButton.dataset.viewTarget === "profile").click();
    });
    return button;
  }

  const saved = isFavorite(targetType, targetId);
  button.textContent = t(saved ? "favorites.remove" : "favorites.save");
  button.setAttribute("aria-pressed", String(saved));
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      if (!cloudReady) throw new Error(t("status.cloudNotReady"));
      await window.OpenCatchCloud.setFavorite(targetType, targetId, !saved);
      favorites = saved
        ? favorites.filter((favorite) =>
          favorite.targetType !== targetType || favorite.targetId !== targetId
        )
        : [{ targetType, targetId }, ...favorites];
      renderAll();
    } catch (error) {
      setMessage(statusElement, getUserFacingError(error, t("favorites.error")), true);
      button.disabled = false;
    }
  });
  return button;
}

function renderShopCard(shop, extraClass, options = {}) {
  const card = document.createElement("article");
  card.className = `shop-card ${extraClass || ""}`.trim();

  if (shop.photos.length > 0) {
    const photos = document.createElement("div");
    photos.className = "shop-photos";
    for (const photo of shop.photos) {
      const image = document.createElement("img");
      image.src = photo.dataUrl;
      image.alt = t("shop.photoAlt", { name: shop.name });
      image.loading = "lazy";
      photos.append(image);
    }
    card.append(photos);
  }

  const title = document.createElement("h3");
  title.textContent = shop.name;
  if (shop.status === "pending" || shop.status === "rejected") {
    const status = document.createElement("span");
    status.className = "tag tag-yellow";
    status.textContent = t(shop.status === "pending" ? "shop.pending" : "shop.rejected");
    title.append(" ", status);
  }

  const address = document.createElement("p");
  address.className = "shop-address";
  const mapLink = document.createElement("a");
  mapLink.href = googleMapsUrl(shop);
  mapLink.target = "_blank";
  mapLink.rel = "noopener noreferrer";
  mapLink.textContent = shop.address;
  mapLink.setAttribute("aria-label", t("shop.map.aria", { address: shop.address }));
  address.append(mapLink);

  const details = document.createElement("div");
  details.className = "shop-tags";
  details.append(
    makeTag(t(typeof shop.open24Hours !== "boolean" ? "shop.hours.unknown" : shop.open24Hours ? "shop.hours.open" : "shop.hours.closed"), shop.open24Hours ? "tag-purple" : "tag-muted"),
    makeTag(t("shop.machineRange", { range: machineCountRangeLabel(shop) }), "tag-lime"),
    makeTag(t(typeof shop.electronicPayment !== "boolean" ? "shop.payment.unknown" : shop.electronicPayment ? "shop.payment.yes" : "shop.payment.no"), "tag-muted")
  );
  const machineTypeTranslation = {
    big: "machines.type.big",
    standard: "machines.type.standard",
    mini: "machines.type.mini"
  };
  for (const machineType of machineTypesForShop(shop)) {
    if (machineTypeTranslation[machineType]) {
      details.append(makeTag(t(machineTypeTranslation[machineType]), "tag-purple"));
    }
  }
  const operatorTranslation = {
    venue_operator_only: "operator.venueOnly",
    venue_operator_and_machine_owner: "operator.venueAndOwner",
    machine_owner_only: "operator.ownerOnly"
  };
  if (operatorTranslation[shop.operatorType]) {
    details.append(makeTag(t(operatorTranslation[shop.operatorType]), "tag-pink"));
  }
  if (shop.chargerRentalAvailable !== null && shop.chargerRentalAvailable !== undefined) {
    details.append(makeTag(t(shop.chargerRentalAvailable ? "shop.charger.yes" : "shop.charger.no"), "tag-muted"));
  }
  const staffKey = typeof shop.hasStaff !== "boolean"
    ? "shop.staff.unknown" : shop.hasStaff ? "shop.staff.yes" : "shop.staff.no";
  details.append(makeTag(t(staffKey), "tag-muted"));
  if (Number.isFinite(options.distanceKm)) {
    details.append(makeTag(t("shop.distance", { distance: options.distanceKm.toFixed(1) }), "tag-purple"));
  }
  for (const tag of shop.tags) details.append(makeTag(translatedTag(tag), "tag-pink"));

  const products = document.createElement("p");
  products.className = "shop-products";
  const label = document.createElement("strong");
  label.textContent = t("shop.products");
  const productNames = splitProducts(shop.products).map(productLabel).join(", ");
  if (productNames) products.append(label, document.createTextNode(productNames));

  const socialAccounts = [];
  if (shop.facebookAccount) socialAccounts.push(t("shop.facebook", { account: shop.facebookAccount }));
  if (shop.instagramAccount) socialAccounts.push(t("shop.instagram", { account: shop.instagramAccount }));
  const socialDetails = socialAccounts.map((account) => {
    const paragraph = document.createElement("p");
    paragraph.className = "shop-products";
    paragraph.textContent = account;
    return paragraph;
  });

  card.append(title, address, details);
  if (productNames) card.append(products);
  if (shop.sourceNotes) {
    const sourceNotes = document.createElement("p");
    sourceNotes.className = "shop-products";
    sourceNotes.textContent = t("shop.sourceNotes", { notes: shop.sourceNotes });
    card.append(sourceNotes);
  }
  card.append(...socialDetails);
  if (cloudConfigured && options.showFavorite !== false) {
    const favoriteStatus = document.createElement("p");
    favoriteStatus.className = "form-status";
    favoriteStatus.setAttribute("role", "status");
    card.append(createFavoriteButton("shop", shop.id, favoriteStatus), favoriteStatus);
  }
  if (!options.viewOnly) {
    const voteGroup = document.createElement("div");
    voteGroup.className = "vote-actions";
    const counts = reactionCounts(shop.id);
    const likeButton = document.createElement("button");
    likeButton.className = "vote-button vote-like";
    likeButton.type = "button";
    likeButton.textContent = t("shop.like", { count: counts.likes });
    likeButton.setAttribute("aria-label", t("shop.likeAria", { name: shop.name, count: counts.likes }));
    likeButton.addEventListener("click", () => recordReaction(shop.id, "likes"));
    const dislikeButton = document.createElement("button");
    dislikeButton.className = "vote-button vote-dislike";
    dislikeButton.type = "button";
    dislikeButton.textContent = t("shop.dislike", { count: counts.dislikes });
    dislikeButton.setAttribute("aria-label", t("shop.dislikeAria", { name: shop.name, count: counts.dislikes }));
    dislikeButton.addEventListener("click", () => recordReaction(shop.id, "dislikes"));
    voteGroup.append(likeButton, dislikeButton);
    card.append(voteGroup);
  }
  const canEditShop = !cloudConfigured || Boolean(currentUser);
  const canDeleteShop = !cloudConfigured
    || currentUser?.role === "admin"
    || Boolean(currentUser && currentUser.id === shop.submittedBy);
  if (!options.viewOnly && (canEditShop || canDeleteShop)) {
    const actions = document.createElement("div");
    actions.className = "shop-form-actions";
    if (canEditShop) {
      actions.append(createActionButton("shop.edit.button", () => beginShopEdit(shop), "button button-secondary"));
    }
    if (canDeleteShop) actions.append(createActionButton("shop.delete.button", async () => {
      if (!window.confirm(t("shop.delete.confirm"))) return;
      try {
        if (cloudConfigured) {
          if (!cloudReady) throw new Error(t("status.cloudNotReady"));
          await window.OpenCatchCloud.deleteShop(shop.id);
          await refreshCloudData();
        } else {
          const updatedShops = shops.filter((existing) => existing.id !== shop.id);
          await saveStore("shops", { version: 1, shops: updatedShops });
          shops = updatedShops;
          renderAll();
        }
        setMessage(document.querySelector("#shop-action-status"), msg("shop.delete.done"), false);
      } catch (error) {
        setMessage(
          document.querySelector("#shop-action-status"),
          getUserFacingError(error, t("error.shopSave")),
          true
        );
      }
    }, "button button-secondary"));
    card.append(actions);
  }
  return card;
}

function renderShopDirectory() {
  const query = searchQuery.value.trim().toLocaleLowerCase();
  const locationQuery = filterLocation.value.trim().toLocaleLowerCase();
  const regionValue = filterRegion.value;
  const openValue = filterOpen.value;
  const paymentValue = filterPayment.value;
  const machinesValue = filterMachines.value;
  const tagValue = filterTag.value;
  const staffValue = filterStaff.value;
  let results = shops.filter((shop) => {
    const matchesText = !query || [shop.name, shop.address, ...productSearchTerms(shop.products), ...shop.tags]
      .some((value) => value.toLocaleLowerCase().includes(query));
    const matchesLocation = !locationQuery || shop.address.toLocaleLowerCase().includes(locationQuery);
    const matchesRegion = regionValue === "any" || regionForAddress(shop.address) === regionValue;
    const matchesOpen = openValue === "any" || shop.open24Hours === (openValue === "yes");
    const matchesPayment = paymentValue === "any" || shop.electronicPayment === (paymentValue === "yes");
    const shopRange = shop.machineCountRange || machineCountRangeFromCount(shop.machineCount);
    const matchesMachines = machinesValue === "any" || shopRange === machinesValue;
    const matchesTag = tagValue === "any" || shop.tags.includes(tagValue);
    const matchesStaff = staffValue === "any" || shop.hasStaff === (staffValue === "yes");
    return matchesText && matchesLocation && matchesRegion && matchesOpen && matchesPayment && matchesMachines && matchesTag && matchesStaff;
  });

  let cards;
  if (nearbyLocation) {
    const rankedShops = results
      .filter(hasShopCoordinates)
      .map((shop) => ({ shop, distanceKm: distanceInKilometers(nearbyLocation, shop) }))
      .sort((left, right) => left.distanceKm - right.distanceKm || left.shop.name.localeCompare(right.shop.name));
    results = rankedShops.map(({ shop }) => shop);
    cards = rankedShops.map(({ shop, distanceKm }) => renderShopCard(shop, "", { distanceKm }));
    setMessage(locationSearchStatus, msg("search.nearby.sorted"), false);
  } else {
    cards = results.map((shop) => renderShopCard(shop));
    setMessage(locationSearchStatus, "", false);
  }
  clearNearbyButton.hidden = !nearbyLocation;
  const list = document.querySelector("#shop-list");
  list.replaceChildren(...cards);
  document.querySelector("#result-count").textContent = t("shop.count", { count: results.length });
  const empty = document.querySelector("#empty-state");
  empty.hidden = results.length > 0;
  document.querySelector("#empty-title").textContent = t(shops.length ? "empty.shop.search" : "empty.shop.title");
  document.querySelector("#empty-copy").textContent = shops.length
    ? t("empty.shop.filtered")
    : cloudConfigured
      ? t("empty.shop.cloud")
      : t("empty.shop.copy");
}

function renderHotProducts() {
  const query = hotQuery.value.trim().toLocaleLowerCase();
  const tagFilter = hotTagFilter.value;
  const hotTags = ["人氣商品", "特別商品", "限時優惠"];
  const results = shops.filter((shop) => {
    const matchingHotTags = shop.tags.filter((tag) => hotTags.includes(tag));
    const matchesTag = tagFilter === "any" ? matchingHotTags.length > 0 : matchingHotTags.includes(tagFilter);
    const matchesText = !query || [shop.name, shop.address, ...productSearchTerms(shop.products), ...shop.tags]
      .some((value) => value.toLocaleLowerCase().includes(query));
    return matchesTag && matchesText;
  });

  const list = document.querySelector("#hot-list");
  list.replaceChildren(...results.map((shop) => renderShopCard(shop, "hot-shop-card")));
  const empty = document.querySelector("#hot-empty");
  empty.hidden = results.length > 0;
  document.querySelector("#hot-empty-title").textContent = t(shops.length ? "empty.hot.filteredTitle" : "empty.shop.title");
  document.querySelector("#hot-empty-copy").textContent = shops.length
    ? t("empty.hot.filtered")
    : cloudConfigured
      ? t("empty.hot.cloud")
      : t("empty.hot.local");
}

function renderProviders() {
  const query = document.querySelector("#provider-query").value.trim().toLocaleLowerCase();
  const results = maintenance.providers.filter((provider) =>
    [provider.name, provider.services, provider.serviceArea, provider.description || ""]
      .some((value) => value.toLocaleLowerCase().includes(query))
  );
  const list = document.querySelector("#provider-list");
  list.replaceChildren(...results.map((provider) => {
    const card = document.createElement("article");
    card.className = "shop-card service-card";
    const title = document.createElement("h3");
    title.textContent = provider.name;
    const area = document.createElement("p");
    area.className = "shop-address";
    area.textContent = t("service.area", { area: provider.serviceArea });
    const services = document.createElement("p");
    services.className = "shop-products";
    services.textContent = t("service.services", { services: provider.services });
    const contact = document.createElement("p");
    contact.className = "shop-products";
    contact.textContent = t("contact.label", { contact: provider.contact });
    card.append(title, area, services, contact);
    return card;
  }));
  document.querySelector("#provider-empty").hidden = results.length > 0;
}

function renderMaintenanceRequests() {
  const list = document.querySelector("#maintenance-request-list");
  const empty = document.querySelector("#maintenance-request-empty");
  if (!list || !empty) return;
  if (cloudConfigured) {
    document.querySelector("#maintenance-request-list-title").textContent = t("request.list.sessionTitle");
    empty.textContent = t("status.requestAdminOnly");
  }

  list.replaceChildren(...maintenance.requests.map((request) => {
    const card = document.createElement("article");
    card.className = "request-card";
    const title = document.createElement("h4");
    title.textContent = request.title;
    const location = document.createElement("p");
    location.textContent = t("request.locationLabel", { location: request.location });
    const description = document.createElement("p");
    description.textContent = request.description;
    const contact = document.createElement("p");
    contact.textContent = t("contact.label", { contact: request.contact });
    card.append(title, location, description, contact);
    return card;
  }));
  empty.hidden = maintenance.requests.length > 0;
}

function renderAdvertisements() {
  const list = document.querySelector("#advertisement-list");
  const empty = document.querySelector("#advertisement-empty");
  if (cloudConfigured) {
    document.querySelector("#advertisement-submissions-title").textContent = t("ad.submissions.sessionTitle");
    empty.textContent = t("status.adAdminOnly");
  }
  list.replaceChildren(...advertisements.map((advertisement) => {
    const card = document.createElement("article");
    card.className = "request-card advert-card";
    const title = document.createElement("h4");
    title.textContent = advertisement.title;
    const type = document.createElement("p");
    type.textContent = t("ad.type.label", { type: t(advertisement.type === "shop" ? "ad.type.shop" : "ad.type.machine") });
    const description = document.createElement("p");
    description.textContent = advertisement.description;
    const status = document.createElement("span");
    status.className = "tag tag-yellow";
    status.textContent = t(`ad.status.${advertisement.status}`);
    card.append(title, type, description, status);
    return card;
  }));
  empty.hidden = advertisements.length > 0;
}

function createActionButton(labelKey, handler, className) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className || "button button-secondary";
  button.textContent = t(labelKey);
  button.addEventListener("click", handler);
  return button;
}

function profileTypeKey(profileType) {
  if (profileType === "shop_owner") return "profile.type.shopOwner";
  if (profileType === "machine_owner") return "profile.type.machineOwner";
  return "profile.type.regularUser";
}

function messageComposer(listing, recipientId, placeholderKey) {
  const form = document.createElement("form");
  form.className = "message-composer";
  const label = document.createElement("label");
  label.className = "field";
  const text = document.createElement("span");
  text.textContent = t("messages.field");
  const input = document.createElement("textarea");
  input.rows = 3;
  input.maxLength = 1000;
  input.required = true;
  input.placeholder = t(placeholderKey);
  label.append(text, input);
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "button button-primary";
  submit.textContent = t("messages.send");
  const status = document.createElement("p");
  status.className = "form-status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  form.append(label, submit, status);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!input.value.trim()) {
      input.focus();
      return;
    }
    submit.disabled = true;
    try {
      if (!cloudReady || !currentUser) throw new Error(t("messages.sendError"));
      await window.OpenCatchCloud.sendMessage(listing.id, recipientId, input.value.trim());
      input.value = "";
      setMessage(status, msg("messages.sent"), false);
      await refreshInbox();
    } catch (error) {
      setMessage(status, getUserFacingError(error, t("messages.sendError")), true);
    } finally {
      submit.disabled = false;
    }
  });
  return form;
}

function renderTradeCard(trade) {
  const card = document.createElement("article");
  card.className = "shop-card inventory-card";
  if (trade.photos?.[0]?.dataUrl) {
    const photo = document.createElement("img");
    photo.className = "trade-photo";
    photo.src = trade.photos[0].dataUrl;
    photo.alt = trade.title;
    photo.loading = "lazy";
    card.append(photo);
  }
  const title = document.createElement("h3");
  title.textContent = trade.title;
  const description = document.createElement("p");
  description.className = "shop-products";
  description.textContent = trade.description;
  const modeName = trade.listingMode === "sale"
    ? t("trade.mode.sale")
    : trade.listingMode === "trade" ? t("trade.mode.trade") : t("trade.mode.saleTrade");
  const mode = document.createElement("p");
  mode.className = "inventory-meta";
  mode.textContent = t("trade.mode.label", { mode: modeName });
  const seller = document.createElement("p");
  seller.className = "inventory-meta";
  seller.textContent = t("trade.seller", {
    name: trade.sellerName || t("trade.sellerUnknown"),
    type: t(profileTypeKey(trade.sellerProfileType))
  });
  card.append(title, mode, seller, description);

  if (trade.price !== null && trade.price !== undefined) {
    const price = document.createElement("p");
    price.className = "inventory-price";
    price.textContent = t("trade.price", {
      price: new Intl.NumberFormat("en-HK", { maximumFractionDigits: 2 }).format(trade.price)
    });
    card.append(price);
  } else if (trade.listingMode !== "trade") {
    const price = document.createElement("p");
    price.className = "inventory-meta";
    price.textContent = t("trade.priceOffers");
    card.append(price);
  }

  if (trade.wantedItem) {
    const wanted = document.createElement("p");
    wanted.className = "shop-products";
    wanted.textContent = t("trade.wanted", { item: trade.wantedItem });
    card.append(wanted);
  }
  const publicContact = trade.sellerContact || trade.contact;
  if (publicContact) {
    const contact = document.createElement("p");
    contact.className = "inventory-contact";
    contact.textContent = t("trade.contact", { contact: publicContact });
    card.append(contact);
  }

  if (currentUser && (currentUser.id === trade.createdBy || currentUser.role === "admin")) {
    card.append(createActionButton("trade.delete", async () => {
      if (!window.confirm(t("trade.deleteConfirm"))) return;
      try {
        await window.OpenCatchCloud.deleteTradeListing(trade.id);
        trades = trades.filter((item) => item.id !== trade.id);
        renderAll();
      } catch (error) {
        setMessage(document.querySelector("#trade-status"), error.message, true);
      }
    }));
  } else if (currentUser) {
    const composeButton = createActionButton("messages.compose", () => {
      openMessageTarget = openMessageTarget === trade.id ? null : trade.id;
      renderAll();
    });
    card.append(composeButton);
    if (openMessageTarget === trade.id) {
      card.append(messageComposer(trade, trade.createdBy, "messages.replyPlaceholder"));
    }
  } else {
    card.append(createActionButton("messages.signIn", () => {
      document.querySelector("#account-panel").scrollIntoView({ behavior: "smooth", block: "center" });
      document.querySelector("#auth-email").focus({ preventScroll: true });
    }));
  }
  return card;
}

let openMessageTarget = null;
let openReplyMessageId = null;

function renderTradeListings() {
  const activeTrades = trades.filter((trade) => trade.status === "active");
  document.querySelector("#trade-list").replaceChildren(...activeTrades.map(renderTradeCard));
  document.querySelector("#trade-empty").hidden = activeTrades.length > 0;
  renderMyInventory();
}

function renderMyInventory() {
  const list = document.querySelector("#my-inventory-list");
  const ownTrades = currentUser ? trades.filter((trade) => trade.createdBy === currentUser.id) : [];
  list.replaceChildren(...ownTrades.map(renderTradeCard));
  document.querySelector("#my-inventory-empty").hidden = ownTrades.length > 0;
}

function renderInbox() {
  const list = document.querySelector("#message-inbox-list");
  const incomingUnread = inboxMessages.filter((message) =>
    currentUser && message.recipientId === currentUser.id && !message.readAt
  ).length;
  const badge = document.querySelector("#message-badge");
  badge.hidden = incomingUnread === 0;
  badge.textContent = incomingUnread > 99 ? "99+" : String(incomingUnread);
  badge.setAttribute("aria-label", t("messages.unreadCount", { count: incomingUnread }));
  const count = document.querySelector("#inbox-unread-count");
  count.hidden = incomingUnread === 0;
  count.textContent = t("messages.unreadCount", { count: incomingUnread });

  list.replaceChildren(...inboxMessages.map((message) => {
    const incoming = message.recipientId === currentUser?.id;
    const card = document.createElement("article");
    card.className = `request-card message-card${incoming && !message.readAt ? " message-unread" : ""}`;
    const heading = document.createElement("h4");
    heading.textContent = t(incoming ? "messages.incoming" : "messages.outgoing", {
      name: incoming
        ? message.senderName || t("trade.sellerUnknown")
        : message.recipientName || t("trade.sellerUnknown")
    });
    const item = document.createElement("p");
    item.className = "inventory-meta";
    item.textContent = t("messages.about", { title: message.listingTitle || "" });
    const body = document.createElement("p");
    body.className = "message-body";
    body.textContent = message.body;
    const date = document.createElement("time");
    date.className = "message-date";
    date.dateTime = message.createdAt;
    date.textContent = new Date(message.createdAt).toLocaleString();
    card.append(heading, item, body, date);
    if (incoming && !message.readAt) {
      card.append(createActionButton("messages.markRead", async () => {
        try {
          await window.OpenCatchCloud.markMessageRead(message.id);
          inboxMessages = inboxMessages.map((itemMessage) =>
            itemMessage.id === message.id
              ? { ...itemMessage, readAt: new Date().toISOString() }
              : itemMessage
          );
          renderInbox();
          setMessage(messageStatus, "", false);
        } catch (error) {
          setMessage(messageStatus, getUserFacingError(error, t("messages.readError")), true);
        }
      }));
    }
    if (incoming) {
      card.append(createActionButton("messages.reply", () => {
        openReplyMessageId = openReplyMessageId === message.id ? null : message.id;
        renderInbox();
      }));
      if (openReplyMessageId === message.id) {
        card.append(messageComposer(
          { id: message.listingId },
          message.senderId,
          "messages.replyPlaceholder"
        ));
      }
    }
    return card;
  }));
  document.querySelector("#message-empty").hidden = inboxMessages.length > 0;
}

async function refreshInbox() {
  if (!cloudConfigured || !currentUser) {
    inboxMessages = [];
    renderInbox();
    return;
  }
  if (inboxRefreshInFlight) {
    inboxRefreshRequested = true;
    return;
  }
  inboxRefreshInFlight = true;
  const requestedUserId = currentUser.id;
  try {
    const messages = await window.OpenCatchCloud.loadMessages();
    if (currentUser?.id === requestedUserId) {
      inboxMessages = messages;
      renderInbox();
      setMessage(messageStatus, "", false);
    }
  } catch (error) {
    if (currentUser?.id === requestedUserId) {
      setMessage(messageStatus, getUserFacingError(error, t("messages.loadError")), true);
    }
  } finally {
    inboxRefreshInFlight = false;
    if (inboxRefreshRequested) {
      inboxRefreshRequested = false;
      if (currentUser) refreshInbox();
    }
  }
}

function renderMachineListings() {
  const list = document.querySelector("#machine-list");
  const visibleListings = machineListings.filter((machine) =>
    machine.status === "approved" || machine.submittedBy === currentUser?.id
  );
  list.replaceChildren(...visibleListings.map((machine) => {
    const card = document.createElement("article");
    card.className = "shop-card";
    const title = document.createElement("h3");
    title.textContent = machine.name;
    if (machine.status !== "approved") {
      const status = document.createElement("span");
      status.className = "tag tag-yellow";
      status.textContent = t(`machines.status.${machine.status}`);
      title.append(" ", status);
    }
    const type = document.createElement("p");
    type.className = "shop-products";
    type.textContent = t(`machines.type.${machine.machineType}`);
    const location = document.createElement("p");
    location.className = "shop-address";
    location.textContent = machine.location;
    const products = document.createElement("p");
    products.className = "shop-products";
    products.textContent = t("machines.products", { products: machine.products });
    const contact = document.createElement("p");
    contact.className = "shop-products";
    contact.textContent = t("machines.contact", { contact: machine.contact });
    card.append(title, type, location, products, contact);
    if (cloudConfigured) {
      const favoriteStatus = document.createElement("p");
      favoriteStatus.className = "form-status";
      favoriteStatus.setAttribute("role", "status");
      card.append(createFavoriteButton("machine", machine.id, favoriteStatus), favoriteStatus);
    }
    if (currentUser && (currentUser.id === machine.submittedBy || currentUser.role === "admin")) {
      card.append(createActionButton("machines.delete", async () => {
        if (!window.confirm(t("machines.deleteConfirm"))) return;
        try {
          await window.OpenCatchCloud.deleteMachineListing(machine.id);
          await refreshCloudData();
        } catch (error) {
          setMessage(document.querySelector("#machine-status"), error.message, true);
        }
      }));
    }
    return card;
  }));
  document.querySelector("#machine-empty").hidden = visibleListings.length > 0;
}

function favoriteCards(records, viewOnly) {
  return records.flatMap((favorite) => {
    if (favorite.targetType === "shop") {
      const shop = shops.find((item) =>
        item.id === favorite.targetId && (!viewOnly || item.status === "approved")
      );
      return shop ? [renderShopCard(shop, "", { viewOnly: true, showFavorite: !viewOnly })] : [];
    }
    const machine = machineListings.find((item) =>
      item.id === favorite.targetId && (
        item.status === "approved" || (!viewOnly && item.submittedBy === currentUser?.id)
      )
    );
    if (!machine) return [];
    const card = document.createElement("article");
    card.className = "shop-card";
    const title = document.createElement("h3");
    title.textContent = machine.name;
    const type = document.createElement("p");
    type.className = "shop-products";
    type.textContent = t(`machines.type.${machine.machineType}`);
    const location = document.createElement("p");
    location.className = "shop-address";
    location.textContent = machine.location;
    const products = document.createElement("p");
    products.className = "shop-products";
    products.textContent = t("machines.products", { products: machine.products });
    card.append(title, type, location, products);
    if (!viewOnly) {
      const status = document.createElement("p");
      status.className = "form-status";
      status.setAttribute("role", "status");
      card.append(createFavoriteButton("machine", machine.id, status), status);
    }
    return [card];
  });
}

function renderFavorites() {
  const ownList = document.querySelector("#favorite-list");
  const ownCards = currentUser ? favoriteCards(favorites, false) : [];
  ownList.replaceChildren(...ownCards);
  document.querySelector("#favorite-empty").hidden = ownCards.length > 0;
  document.querySelector("#favorites-share-link").value = currentUser?.favoritesPublic
    ? createFavoritesShareUrl(currentUser.favoritesShareToken)
    : "";

  if (!sharedFavoritesShareToken) return;
  const sharedList = document.querySelector("#shared-favorites-list");
  const sharedCards = sharedFavorites ? favoriteCards(sharedFavorites.favorites, true) : [];
  sharedList.replaceChildren(...sharedCards);
  document.querySelector("#shared-favorites-empty").hidden =
    !sharedFavorites || sharedCards.length > 0;
  document.querySelector("#shared-favorites-owner").textContent = sharedFavorites
    ? t("favorites.sharedOwner", { name: sharedFavorites.displayName || t("favorites.sharedOwnerUnknown") })
    : "";
}

// The share URL carries a private random token; the database function still checks the owner's opt-in.
function createFavoritesShareUrl(shareToken) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("favorites", shareToken);
  return url.toString();
}

function renderAdminConsole() {
  const shopList = document.querySelector("#admin-shop-list");
  const pendingCount = adminShops.filter((shop) => shop.status === "pending").length;
  shopList.replaceChildren(...adminShops.map((shop) => {
    const card = document.createElement("article");
    card.className = "request-card";
    const title = document.createElement("h4");
    title.textContent = shop.name;
    const address = document.createElement("p");
    address.textContent = shop.address;
    const status = document.createElement("p");
    status.textContent = t(shop.status === "pending"
      ? "shop.pending"
      : shop.status === "rejected" ? "shop.rejected" : "shop.approved");
    const actions = document.createElement("div");
    actions.className = "admin-actions";
    if (shop.status === "pending") {
      for (const [label, value] of [["admin.approve", "approved"], ["admin.reject", "rejected"]]) {
        actions.append(createActionButton(label, async () => {
          try {
            await window.OpenCatchCloud.moderateShop(shop.id, value);
            await refreshCloudData();
            setMessage(document.querySelector("#admin-status"), msg("admin.actionDone"), false);
          } catch (error) {
            setMessage(document.querySelector("#admin-status"), error.message, true);
          }
        }));
      }
    }
    actions.append(createActionButton("admin.delete", async () => {
      if (!window.confirm(t("admin.deleteConfirm"))) return;
      try {
        await window.OpenCatchCloud.deleteShop(shop.id);
        await refreshCloudData();
        setMessage(document.querySelector("#admin-status"), msg("admin.actionDone"), false);
      } catch (error) {
        setMessage(document.querySelector("#admin-status"), error.message, true);
      }
    }));
    card.append(title, address, status, actions);
    return card;
  }));
  document.querySelector("#admin-shop-empty").hidden = pendingCount > 0;

  const renderAdminItems = (containerId, items, describe, onDelete, moderate) => {
    const container = document.querySelector(containerId);
    container.replaceChildren(...items.map((item) => {
      const card = document.createElement("article");
      card.className = "request-card";
      const title = document.createElement("h4");
      title.textContent = item.title || item.name;
      const description = document.createElement("p");
      description.textContent = describe(item);
      card.append(title, description);
      const actions = document.createElement("div");
      actions.className = "admin-actions";
      if (moderate) {
        for (const [label, value] of [["admin.approve", "approved"], ["admin.reject", "rejected"]]) {
          if (item.status === "pending") {
            actions.append(createActionButton(label, async () => {
              try {
                await moderate(item.id, value);
                await refreshCloudData();
                setMessage(document.querySelector("#admin-status"), msg("admin.actionDone"), false);
              } catch (error) {
                setMessage(document.querySelector("#admin-status"), error.message, true);
              }
            }));
          }
        }
      }
      actions.append(createActionButton("admin.delete", async () => {
        if (!window.confirm(t("admin.deleteConfirm"))) return;
        try {
          await onDelete(item.id);
          await refreshCloudData();
          setMessage(document.querySelector("#admin-status"), msg("admin.actionDone"), false);
        } catch (error) {
          setMessage(document.querySelector("#admin-status"), error.message, true);
        }
      }));
      card.append(actions);
      return card;
    }));
  };
  renderAdminItems("#admin-request-list", adminData.requests, (item) => `${item.location} · ${item.description}`, window.OpenCatchCloud.deleteMaintenanceRequest);
  renderAdminItems("#admin-provider-list", adminData.providers, (item) => `${item.serviceArea} · ${item.services}`, window.OpenCatchCloud.deleteProvider);
  renderAdminItems("#admin-ad-list", adminData.advertisements, (item) => `${item.status} · ${item.description}`, window.OpenCatchCloud.deleteAdvertisement, window.OpenCatchCloud.moderateAdvertisement);
  renderAdminItems(
    "#admin-machine-list",
    adminData.machines,
    (item) => `${t(`machines.type.${item.machineType}`)} · ${item.location} · ${item.products} · ${item.contact} · ${t(item.status === "approved" ? "shop.approved" : `machines.status.${item.status}`)}`,
    window.OpenCatchCloud.deleteMachineListing,
    window.OpenCatchCloud.moderateMachineListing
  );
}

function renderAll() {
  renderShopDirectory();
  renderHotProducts();
  renderProviders();
  renderMaintenanceRequests();
  renderAdvertisements();
  renderTradeListings();
  renderInbox();
  renderMachineListings();
  renderFavorites();
  if (currentUser?.role === "admin") renderAdminConsole();
}

async function recordReaction(shopId, reactionType) {
  if (cloudConfigured) {
    try {
      if (!cloudReady) throw new Error(t("status.voteNotSaved"));
      const updated = await window.OpenCatchCloud.recordReaction(
        shopId,
        reactionType === "likes" ? "like" : "dislike"
      );
      reactions = [...reactions.filter((reaction) => reaction.shopId !== shopId), updated];
      renderAll();
    } catch (error) {
      const errorMessage = getUserFacingError(error, t("error.voteSave"));
      for (const status of document.querySelectorAll("[data-reaction-status]")) setMessage(status, errorMessage, true);
    }
    return;
  }

  const existing = reactions.find((reaction) => reaction.shopId === shopId);
  const updatedReactions = existing
    ? reactions.map((reaction) => reaction.shopId === shopId
      ? { ...reaction, [reactionType]: reaction[reactionType] + 1 }
      : reaction)
    : [...reactions, { shopId, likes: reactionType === "likes" ? 1 : 0, dislikes: reactionType === "dislikes" ? 1 : 0 }];

  try {
    await saveStore("reactions", { version: 1, reactions: updatedReactions });
    reactions = updatedReactions;
    renderAll();
  } catch (error) {
    const message = error.name === "AbortError"
      ? msg("error.saveCancelled.vote")
      : getUserFacingError(error, t("error.voteSave"));
    for (const status of document.querySelectorAll("[data-reaction-status]")) setMessage(status, message, true);
  }
}

function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function refreshCloudData() {
  const data = await window.OpenCatchCloud.loadPublicData();
  shops = data.shops;
  reactions = data.reactions;
  maintenance.providers = data.providers;
  trades = data.trades;
  machineListings = data.machines;
  favorites = currentUser ? await window.OpenCatchCloud.loadFavorites() : [];
  advertisements = [];
  maintenance.requests = [];
  adminShops = [];
  adminData = { providers: [], requests: [], advertisements: [], machines: [] };
  if (currentUser?.role === "admin") {
    adminData = await window.OpenCatchCloud.loadAdminData();
    adminShops = adminData.shops;
    maintenance.providers = adminData.providers;
    maintenance.requests = adminData.requests;
    advertisements = adminData.advertisements;
    machineListings = data.machines;
  }
  renderAll();
  await refreshInbox();
}

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (authSignupMode && !/^[A-Za-z0-9_]{3,30}$/.test(authUsername.value.trim())) {
    setMessage(authStatus, msg("auth.usernameInvalid"), true);
    authUsername.focus();
    return;
  }
  if (!authForm.reportValidity()) return;
  const action = authSignupMode ? "signup" : "signin";
  const buttons = [...authForm.querySelectorAll("button")];
  buttons.forEach((button) => { button.disabled = true; });
  try {
    const email = authEmail.value.trim();
    const identifier = authIdentifier.value.trim();
    const username = authUsername.value.trim();
    const password = document.querySelector("#auth-password").value;
    if (action === "signup") {
      const result = await window.OpenCatchCloud.signUp(email, password, username);
      if (!result.access_token) {
        setMessage(authStatus, msg("auth.signupCheck"), false);
        return;
      }
    } else {
      await window.OpenCatchCloud.signIn(identifier, password);
    }
    currentUser = await window.OpenCatchCloud.getProfile();
    profileFormDirty = false;
    updateAccessUI();
    await refreshCloudData();
    setMessage(authStatus, msg("auth.signinSuccess"), false);
    authForm.reset();
    setAuthSignupMode(false);
  } catch (error) {
    setMessage(authStatus, getUserFacingError(error, error.message), true);
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
});

authModeToggle.addEventListener("click", () => {
  authForm.reset();
  setAuthSignupMode(!authSignupMode);
  setMessage(authStatus, "", false);
});

authResend.addEventListener("click", async () => {
  const email = authIdentifier.value.trim();
  if (!email.includes("@")) {
    setMessage(authStatus, msg("auth.resendEmailRequired"), true);
    authIdentifier.focus();
    return;
  }
  authResend.disabled = true;
  try {
    await window.OpenCatchCloud.resendConfirmation(email);
    setMessage(authStatus, msg("auth.resendSent"), false);
  } catch (error) {
    setMessage(authStatus, getUserFacingError(error, error.message), true);
  } finally {
    authResend.disabled = false;
  }
});

document.querySelector("#auth-signout").addEventListener("click", async () => {
  try {
    await window.OpenCatchCloud.signOut();
    currentUser = null;
    profileFormDirty = false;
    inboxMessages = [];
    openMessageTarget = null;
    openReplyMessageId = null;
    updateAccessUI();
    await refreshCloudData();
    setMessage(authStatus, "", false);
  } catch (error) {
    setMessage(authStatus, getUserFacingError(error, error.message), true);
  }
});

shopForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!shopForm.reportValidity()) return;

  const submitButton = shopForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const shopBeingEdited = editingShop;
    const formData = new FormData(shopForm);
    const name = String(formData.get("name")).trim();
    const address = String(formData.get("address")).trim();
    const selectedProducts = formData.getAll("products").map(String);
    const otherProducts = String(formData.get("otherProducts") || "").trim();
    const products = [...selectedProducts, otherProducts].filter(Boolean).join(", ");
    const machineTypes = [...new Set(formData.getAll("machineTypes").map(String))];
    const latitudeValue = String(formData.get("latitude") || "").trim();
    const longitudeValue = String(formData.get("longitude") || "").trim();
    const customTags = document.querySelector("#custom-tags").value
      .split(/[，,]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    const tags = [...new Set([...formData.getAll("shopTags"), ...customTags])];
    if (tags.length > 10 || tags.some((tag) => tag.length > 30)) {
      throw new Error(t("error.tags"));
    }
    if (!name || !address) {
      throw new Error(t("error.shopRequired"));
    }
    if (products.length > 1000) throw new Error(t("error.productsTooLong"));
    if (!machineTypes.length) throw new Error(t("error.machineTypesRequired"));
    if (Boolean(latitudeValue) !== Boolean(longitudeValue)) {
      throw new Error(t("error.coordinatesPair"));
    }
    const latitude = latitudeValue ? Number(latitudeValue) : null;
    const longitude = longitudeValue ? Number(longitudeValue) : null;
    if (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)
      || longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
      throw new Error(t("error.coordinatesRange"));
    }
    const machineCountRange = String(formData.get("machineCountRange"));
    if (!machineCountRanges.some(([value]) => value === machineCountRange)) {
      throw new Error(t("error.machineRangeRequired"));
    }
    const machineCount = {
      "under-5": 4,
      "5-10": 10,
      "10-20": 20,
      "20-30": 30,
      "30-plus": 30
    }[machineCountRange];

    const newShop = {
      id: shopBeingEdited?.id || createId(),
      name,
      address,
      latitude,
      longitude,
      open24Hours: formData.get("open24Hours") === "yes",
      machineCount,
      machineCountRange,
      machineTypes,
      bigMachineCount: null,
      standardMachineCount: null,
      miniMachineCount: null,
      products,
      sourceNotes: shopBeingEdited?.sourceNotes || "",
      hasStaff: formData.get("hasStaff") === "yes",
      tags,
      photos: photoInput.files.length
        ? await getSelectedPhotos(photoInput.files)
        : shopBeingEdited?.photos || [],
      electronicPayment: formData.get("electronicPayment") === "yes",
      operatorType: String(formData.get("operatorType")),
      facebookAccount: String(formData.get("facebookAccount") || "").trim(),
      instagramAccount: String(formData.get("instagramAccount") || "").trim(),
      chargerRentalAvailable: formData.get("chargerRentalAvailable") === ""
        ? null
        : formData.get("chargerRentalAvailable") === "yes",
      status: shopBeingEdited
        ? cloudConfigured && currentUser?.role !== "admin" ? "pending" : shopBeingEdited.status
        : cloudConfigured && currentUser?.role !== "admin" ? "pending" : "approved",
      submittedBy: cloudConfigured && currentUser?.role !== "admin"
        ? currentUser?.id || null
        : shopBeingEdited?.submittedBy || null
    };
    let message;
    if (shopBeingEdited) {
      if (cloudConfigured) {
        if (!cloudReady || !currentUser) throw new Error(t("status.cloudNotReady"));
        await window.OpenCatchCloud.updateShop(newShop);
        message = currentUser.role === "admin" ? msg("shop.edit.saved") : msg("shop.edit.pending");
      } else {
        const updatedShops = shops.map((shop) => shop.id === newShop.id ? newShop : shop);
        message = await saveStore("shops", { version: 1, shops: updatedShops });
      }
      shops = shops.map((shop) => shop.id === newShop.id ? newShop : shop);
    } else {
      const updatedShops = [...shops, newShop];
      message = await saveStore("shops", { version: 1, shops: updatedShops });
      shops = updatedShops;
    }
    editingShop = null;
    shopForm.reset();
    renderPhotoPreview();
    updateShopFormMode();
    renderAll();
    setMessage(formStatus, !shopBeingEdited && cloudConfigured && currentUser?.role !== "admin"
      ? msg("status.shopPending") : message, false);
  } catch (error) {
    const message = error.name === "AbortError"
      ? msg("error.saveCancelled.shop")
      : getUserFacingError(error, t("error.shopSave"));
    setMessage(formStatus, message, true);
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#shop-edit-cancel").addEventListener("click", cancelShopEdit);

profileForm.addEventListener("input", () => {
  profileFormDirty = true;
});

profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!profileForm.reportValidity()) return;
  const submitButton = profileForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    if (!cloudReady || !currentUser) throw new Error(t("profile.error"));
    const formData = new FormData(profileForm);
    const displayName = String(formData.get("displayName")).trim();
    const contact = String(formData.get("contact") || "").trim();
    const showContact = formData.get("showContact") === "on";
    const favoritesPublic = formData.get("favoritesPublic") === "on";
    if (!displayName) throw new Error(t("profile.nameRequired"));
    if (showContact && !contact) throw new Error(t("profile.contactRequired"));
    const profile = await window.OpenCatchCloud.updateProfile({
      displayName,
      profileType: String(formData.get("profileType")),
      contact,
      showContact,
      favoritesPublic
    });
    currentUser = profile;
    profileFormDirty = false;
    updateAccessUI();
    await refreshCloudData();
    setMessage(document.querySelector("#profile-status"), msg("profile.saved"), false);
  } catch (error) {
    setMessage(
      document.querySelector("#profile-status"),
      getUserFacingError(error, t("profile.error")),
      true
    );
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#favorites-copy-link").addEventListener("click", async () => {
  const linkInput = document.querySelector("#favorites-share-link");
  const status = document.querySelector("#favorites-share-status");
  if (!currentUser?.favoritesPublic) return;
  if (!["http:", "https:"].includes(window.location.protocol)) {
    setMessage(status, msg("favorites.hostRequired"), true);
    return;
  }
  if (!navigator.clipboard?.writeText) {
    linkInput.focus();
    linkInput.select();
    setMessage(status, msg("favorites.copyManual"), false);
    return;
  }
  try {
    await navigator.clipboard.writeText(linkInput.value);
    setMessage(status, msg("favorites.copied"), false);
  } catch (error) {
    if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
      linkInput.focus();
      linkInput.select();
      setMessage(status, msg("favorites.copyManual"), false);
      return;
    }
    setMessage(status, getUserFacingError(error, t("favorites.copyError")), true);
  }
});

document.querySelector("#trade-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    if (!cloudReady || !currentUser) throw new Error(t("status.cloudNotReady"));
    if (!currentUser.displayName?.trim()) throw new Error(t("profile.nameRequired"));
    const formData = new FormData(form);
    const [photo] = document.querySelector("#trade-photo").files;
    let photos = [];
    if (photo) photos = await getSelectedPhotos([photo]);
    const priceValue = String(formData.get("price") || "").trim();
    const price = priceValue ? Number(priceValue) : null;
    if (price !== null && (!Number.isFinite(price) || price < 0 || price > 9999999.99)) {
      throw new Error(t("trade.priceInvalid"));
    }
    const listing = await window.OpenCatchCloud.insertTradeListing({
      id: createId(),
      title: String(formData.get("title")).trim(),
      description: String(formData.get("description")).trim(),
      wantedItem: String(formData.get("wantedItem") || "").trim(),
      listingMode: String(formData.get("listingMode")),
      price,
      photos
    });
    trades = [{
      ...listing,
      sellerName: currentUser.displayName,
      sellerProfileType: currentUser.profileType,
      sellerContact: currentUser.showContact ? currentUser.contact : ""
    }, ...trades];
    form.reset();
    renderAll();
    setMessage(document.querySelector("#trade-status"), msg("trade.created"), false);
  } catch (error) {
    setMessage(document.querySelector("#trade-status"), getUserFacingError(error, t("error.tradeSave")), true);
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#machine-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    if (!cloudReady || !currentUser) throw new Error(t("status.cloudNotReady"));
    const formData = new FormData(form);
    const listing = await window.OpenCatchCloud.insertMachineListing({
      id: createId(),
      name: String(formData.get("name")).trim(),
      machineType: String(formData.get("machineType")),
      location: String(formData.get("location")).trim(),
      products: String(formData.get("products")).trim(),
      contact: String(formData.get("contact")).trim()
    });
    machineListings = [listing, ...machineListings.filter((item) => item.id !== listing.id)];
    form.reset();
    renderMachineListings();
    setMessage(document.querySelector("#machine-status"), msg("machines.created"), false);
  } catch (error) {
    setMessage(document.querySelector("#machine-status"), getUserFacingError(error, t("error.machineSave")), true);
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#advertisement-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const formData = new FormData(form);
    const advertisement = {
      id: createId(),
      type: String(formData.get("type")),
      title: String(formData.get("title")).trim(),
      description: String(formData.get("description")).trim(),
      contact: String(formData.get("contact")).trim(),
      status: "pending",
      createdAt: new Date().toISOString()
    };
    const updatedAdvertisements = [...advertisements, advertisement];
    const message = await saveStore("advertisements", { version: 1, advertisements: updatedAdvertisements });
    advertisements = updatedAdvertisements;
    form.reset();
    renderAdvertisements();
    setMessage(document.querySelector("#advertisement-status"), msg("status.adPending", { message }), false);
  } catch (error) {
    const message = error.name === "AbortError"
      ? msg("error.saveCancelled.ad")
      : getUserFacingError(error, t("error.adSave"));
    setMessage(document.querySelector("#advertisement-status"), message, true);
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#maintenance-request-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const formData = new FormData(form);
    const request = {
      id: createId(),
      title: String(formData.get("title")).trim(),
      location: String(formData.get("location")).trim(),
      description: String(formData.get("description")).trim(),
      contact: String(formData.get("contact")).trim(),
      createdAt: new Date().toISOString()
    };
    const updatedMaintenance = { ...maintenance, requests: [...maintenance.requests, request] };
    const message = await saveStore("maintenance", { version: 1, ...updatedMaintenance });
    maintenance = updatedMaintenance;
    form.reset();
    renderMaintenanceRequests();
    setMessage(document.querySelector("#maintenance-status"), msg("status.requestListed", { message }), false);
  } catch (error) {
    const message = error.name === "AbortError"
      ? msg("error.saveCancelled.request")
      : getUserFacingError(error, t("error.requestSave"));
    setMessage(document.querySelector("#maintenance-status"), message, true);
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#maintenance-provider-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const formData = new FormData(form);
    const provider = {
      id: createId(),
      name: String(formData.get("name")).trim(),
      services: String(formData.get("services")).trim(),
      serviceArea: String(formData.get("serviceArea")).trim(),
      contact: String(formData.get("contact")).trim()
    };
    const updatedMaintenance = { ...maintenance, providers: [...maintenance.providers, provider] };
    const message = await saveStore("maintenance", { version: 1, ...updatedMaintenance });
    maintenance = updatedMaintenance;
    form.reset();
    renderProviders();
    setMessage(document.querySelector("#maintenance-status"), msg("status.providerRegistered", { message }), false);
  } catch (error) {
    const message = error.name === "AbortError"
      ? msg("error.saveCancelled.provider")
      : getUserFacingError(error, t("error.providerSave"));
    setMessage(document.querySelector("#maintenance-status"), message, true);
  } finally {
    submitButton.disabled = false;
  }
});

for (const button of document.querySelectorAll("[data-store-open]")) {
  button.addEventListener("click", async () => {
    const storeKey = button.dataset.storeOpen;
    try {
      await openStoreFile(storeKey);
    } catch (error) {
      if (error.name !== "AbortError") {
        stores[storeKey].handle = null;
        setStoreStatus(storeKey, msg("status.fileOpenError"), getUserFacingError(error, t("error.openFile")), false);
      }
    }
  });
}

for (const button of document.querySelectorAll("[data-store-download]")) {
  button.addEventListener("click", () => {
    const storeKey = button.dataset.storeDownload;
    downloadStore(storeKey, getStoreData(storeKey));
  });
}

for (const input of document.querySelectorAll("[data-store-input]")) {
  input.addEventListener("change", async () => {
    const [file] = input.files;
    if (!file) return;
    const storeKey = input.dataset.storeInput;
    try {
      await loadFallbackStore(storeKey, file);
    } catch (error) {
      setStoreStatus(storeKey, msg("status.fileLoadError"), getUserFacingError(error, t("error.loadFile")), false);
    } finally {
      input.value = "";
    }
  });
}

for (const button of viewButtons) {
  button.addEventListener("click", () => {
    const viewName = button.dataset.viewTarget;
    for (const view of appViews) view.hidden = view.id !== `view-${viewName}`;
    for (const navButton of viewButtons) {
      const isActive = navButton === button;
      navButton.classList.toggle("active", isActive);
      if (isActive) navButton.setAttribute("aria-current", "page");
      else navButton.removeAttribute("aria-current");
    }
    if (viewName === "profile") refreshInbox();
    scrollAppToTop();
  });
}

window.setInterval(() => {
  if (currentUser && document.visibilityState === "visible") refreshInbox();
}, 30000);
document.addEventListener("visibilitychange", () => {
  if (currentUser && document.visibilityState === "visible") refreshInbox();
});

for (const filter of [searchQuery, filterOpen, filterPayment, filterMachines, filterTag]) {
  filter.addEventListener("input", renderShopDirectory);
  filter.addEventListener("change", renderShopDirectory);
}
for (const filter of [filterLocation, filterRegion, filterStaff]) {
  filter.addEventListener("input", renderShopDirectory);
  filter.addEventListener("change", renderShopDirectory);
}
searchNearbyButton.addEventListener("click", () => {
  requestDeviceLocation((location) => {
    nearbyLocation = location;
    renderShopDirectory();
  }, (messageKey) => {
    setMessage(locationSearchStatus, msg(messageKey), true);
  });
});
clearNearbyButton.addEventListener("click", () => {
  nearbyLocation = null;
  renderShopDirectory();
  searchNearbyButton.focus();
});
for (const filter of [hotQuery, hotTagFilter]) {
  filter.addEventListener("input", renderHotProducts);
  filter.addEventListener("change", renderHotProducts);
}
document.querySelector("#provider-query").addEventListener("input", renderProviders);
photoInput.addEventListener("change", renderPhotoPreview);
document.querySelector("#shop-use-current-location").addEventListener("click", () => {
  requestDeviceLocation((location) => {
    document.querySelector("#shop-latitude").value = location.latitude.toFixed(6);
    document.querySelector("#shop-longitude").value = location.longitude.toFixed(6);
    setMessage(shopLocationStatus, msg("field.coordinates.captured"), false);
  }, (messageKey) => {
    setMessage(shopLocationStatus, msg(messageKey), true);
  });
});

for (const button of document.querySelectorAll("[data-maintenance-tab]")) {
  button.addEventListener("click", () => {
    const tabName = button.dataset.maintenanceTab;
    for (const tab of document.querySelectorAll("[data-maintenance-tab]")) {
      const active = tab === button;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    }
    for (const panel of document.querySelectorAll("[data-maintenance-panel]")) {
      panel.hidden = panel.dataset.maintenancePanel !== tabName;
    }
  });
}

document.querySelector("#clear-filters").addEventListener("click", () => {
  searchQuery.value = "";
  filterLocation.value = "";
  filterRegion.value = "any";
  filterOpen.value = "any";
  filterPayment.value = "any";
  filterMachines.value = "any";
  filterTag.value = "any";
  filterStaff.value = "any";
  nearbyLocation = null;
  renderShopDirectory();
  searchQuery.focus();
});

async function initializeStorage() {
  updateAccessUI();
  if (!cloudConfigured) {
    setStoreStatus(
      "shops",
      msg("status.store.notSet"),
      msg("status.store.notSetDescription"),
      false
    );
    return;
  }

  const shopImportButton = document.querySelector('[data-store-open="shops"]');
  shopImportButton.dataset.i18n = "store.shop.import";
  shopImportButton.textContent = t("store.shop.import");
  for (const button of document.querySelectorAll("[data-store-open]")) {
    if (button.dataset.storeOpen !== "shops") button.hidden = true;
  }
  for (const storeKey of Object.keys(stores)) {
    setStoreStatus(storeKey, msg("status.store.connecting"), msg("status.store.loading"), false);
  }

  try {
    try {
      currentUser = await window.OpenCatchCloud.restoreSession();
    } catch (error) {
      window.OpenCatchCloud.clearSession();
      currentUser = null;
      setMessage(authStatus, getUserFacingError(error, error.message), true);
    }
    updateAccessUI();
    await refreshCloudData();
    cloudReady = true;
    if (sharedFavoritesShareToken) {
      viewButtons.find((button) => button.dataset.viewTarget === "profile").click();
      try {
        sharedFavorites = await window.OpenCatchCloud.loadSharedFavorites(sharedFavoritesShareToken);
      } catch (error) {
        sharedFavorites = null;
        const message = error.message === "favorites.private"
          ? t("favorites.private")
          : getUserFacingError(error, t("favorites.loadError"));
        setMessage(document.querySelector("#shared-favorites-status"), message, true);
      }
      renderFavorites();
    }
    for (const storeKey of Object.keys(stores)) {
      setStoreStatus(storeKey, msg("status.store.connected"), storeDescription(storeKey), true);
    }
  } catch (error) {
    const message = getUserFacingError(error, "請檢查 Project URL、anon key、網絡及 SQL/RLS 設定。");
    for (const storeKey of Object.keys(stores)) {
      setStoreStatus(storeKey, msg("status.store.error"), message, false);
    }
  }
}

document.querySelector("#language-toggle").addEventListener("click", () => {
  window.OpenCatchI18n.toggle();
  setAuthSignupMode(authSignupMode);
  for (const [storeKey, status] of storeStatuses) {
    setStoreStatus(storeKey, status.title, status.description, status.connected);
  }
  for (const [element, status] of messageStatuses) {
    setMessage(element, status.message, status.isError);
  }
  renderAll();
  renderPhotoPreview();
  updateAccessUI();
});

updateAccessUI();
renderAll();
initializeStorage();
