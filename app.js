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
const storeStatuses = new Map();
const messageStatuses = new Map();
const cloudConfigured = Boolean(window.OpenCatchCloud?.configured);
let cloudReady = false;

const shopForm = document.querySelector("#shop-form");
const formStatus = document.querySelector("#form-status");
const photoInput = document.querySelector("#shop-photos");
const photoPreview = document.querySelector("#photo-preview");
const searchQuery = document.querySelector("#search-query");
const filterOpen = document.querySelector("#filter-open");
const filterPayment = document.querySelector("#filter-payment");
const filterMachines = document.querySelector("#filter-machines");
const filterTag = document.querySelector("#filter-tag");
const hotQuery = document.querySelector("#hot-query");
const hotTagFilter = document.querySelector("#hot-tag-filter");
const viewButtons = [...document.querySelectorAll(".side-nav-link")];
const appViews = [...document.querySelectorAll(".app-view")];

const machineCount = document.querySelector("#machine-count");
for (let count = 1; count <= 100; count += 1) {
  const option = document.createElement("option");
  option.value = String(count);
  option.textContent = String(count);
  machineCount.append(option);

  const filterOption = document.createElement("option");
  filterOption.value = String(count);
  filterOption.textContent = String(count);
  filterMachines.append(filterOption);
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

function setStoreStatus(storeKey, title, description, connected) {
  storeStatuses.set(storeKey, { title, description, connected });
  for (const panel of document.querySelectorAll(`[data-store-panel="${storeKey}"]`)) {
    panel.querySelector("[data-store-title]").textContent = localizedText(title);
    panel.querySelector("[data-store-description]").textContent = localizedText(description);
    panel.querySelector("[data-store-indicator]").classList.toggle("connected", connected);
  }
}

function getUserFacingError(error, fallback) {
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
      typeof shop.open24Hours === "boolean" &&
      Number.isInteger(shop.machineCount) &&
      shop.machineCount >= 1 &&
      shop.machineCount <= 100 &&
      typeof shop.products === "string" &&
      typeof shop.electronicPayment === "boolean" &&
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

function renderShopCard(shop, extraClass) {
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

  const address = document.createElement("p");
  address.className = "shop-address";
  address.textContent = shop.address;

  const details = document.createElement("div");
  details.className = "shop-tags";
  details.append(
    makeTag(t(shop.open24Hours ? "shop.hours.open" : "shop.hours.closed"), shop.open24Hours ? "tag-purple" : "tag-muted"),
    makeTag(t("shop.machines", { count: shop.machineCount }), "tag-lime"),
    makeTag(t(shop.electronicPayment ? "shop.payment.yes" : "shop.payment.no"), "tag-muted")
  );
  for (const tag of shop.tags) details.append(makeTag(translatedTag(tag), "tag-pink"));

  const products = document.createElement("p");
  products.className = "shop-products";
  const label = document.createElement("strong");
  label.textContent = t("shop.products");
  products.append(label, document.createTextNode(shop.products));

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

  card.append(title, address, details, products, voteGroup);
  return card;
}

function renderShopDirectory() {
  const query = searchQuery.value.trim().toLocaleLowerCase();
  const openValue = filterOpen.value;
  const paymentValue = filterPayment.value;
  const machinesValue = filterMachines.value;
  const tagValue = filterTag.value;
  const results = shops.filter((shop) => {
    const matchesText = !query || [shop.name, shop.address, shop.products, ...shop.tags]
      .some((value) => value.toLocaleLowerCase().includes(query));
    const matchesOpen = openValue === "any" || shop.open24Hours === (openValue === "yes");
    const matchesPayment = paymentValue === "any" || shop.electronicPayment === (paymentValue === "yes");
    const matchesMachines = machinesValue === "any" || shop.machineCount === Number(machinesValue);
    const matchesTag = tagValue === "any" || shop.tags.includes(tagValue);
    return matchesText && matchesOpen && matchesPayment && matchesMachines && matchesTag;
  });

  const list = document.querySelector("#shop-list");
  list.replaceChildren(...results.map((shop) => renderShopCard(shop)));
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
    const matchesText = !query || [shop.name, shop.address, shop.products, ...shop.tags]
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

function renderAll() {
  renderShopDirectory();
  renderHotProducts();
  renderProviders();
  renderMaintenanceRequests();
  renderAdvertisements();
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

shopForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!shopForm.reportValidity()) return;

  const submitButton = shopForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const formData = new FormData(shopForm);
    const name = String(formData.get("name")).trim();
    const address = String(formData.get("address")).trim();
    const products = String(formData.get("products")).trim();
    const customTags = document.querySelector("#custom-tags").value
      .split(/[，,]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    const tags = [...new Set([...formData.getAll("shopTags"), ...customTags])];
    if (tags.length > 10 || tags.some((tag) => tag.length > 30)) {
      throw new Error(t("error.tags"));
    }
    if (!name || !address || !products) {
      throw new Error(t("error.shopRequired"));
    }

    const newShop = {
      id: createId(),
      name,
      address,
      open24Hours: formData.get("open24Hours") === "yes",
      machineCount: Number(formData.get("machineCount")),
      products,
      tags,
      photos: await getSelectedPhotos(photoInput.files),
      electronicPayment: formData.get("electronicPayment") === "yes"
    };
    const updatedShops = [...shops, newShop];
    const message = await saveStore("shops", { version: 1, shops: updatedShops });
    shops = updatedShops;
    shopForm.reset();
    renderPhotoPreview();
    renderAll();
    setMessage(formStatus, message, false);
  } catch (error) {
    const message = error.name === "AbortError"
      ? msg("error.saveCancelled.shop")
      : getUserFacingError(error, t("error.shopSave"));
    setMessage(formStatus, message, true);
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
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

for (const filter of [searchQuery, filterOpen, filterPayment, filterMachines, filterTag]) {
  filter.addEventListener("input", renderShopDirectory);
  filter.addEventListener("change", renderShopDirectory);
}
for (const filter of [hotQuery, hotTagFilter]) {
  filter.addEventListener("input", renderHotProducts);
  filter.addEventListener("change", renderHotProducts);
}
document.querySelector("#provider-query").addEventListener("input", renderProviders);
photoInput.addEventListener("change", renderPhotoPreview);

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
  filterOpen.value = "any";
  filterPayment.value = "any";
  filterMachines.value = "any";
  filterTag.value = "any";
  renderShopDirectory();
  searchQuery.focus();
});

async function initializeStorage() {
  if (!cloudConfigured) {
    setStoreStatus(
      "shops",
      msg("status.store.notSet"),
      msg("status.store.notSetDescription"),
      false
    );
    return;
  }

  document.querySelector('[data-store-open="shops"]').textContent = t("store.shop.import");
  for (const button of document.querySelectorAll("[data-store-open]")) {
    if (button.dataset.storeOpen !== "shops") button.hidden = true;
  }
  for (const storeKey of Object.keys(stores)) {
    setStoreStatus(storeKey, msg("status.store.connecting"), msg("status.store.loading"), false);
  }

  try {
    const data = await window.OpenCatchCloud.loadPublicData();
    shops = data.shops;
    reactions = data.reactions;
    maintenance.providers = data.providers;
    cloudReady = true;
    for (const storeKey of Object.keys(stores)) {
      setStoreStatus(storeKey, msg("status.store.connected"), storeDescription(storeKey), true);
    }
    renderAll();
  } catch (error) {
    const message = getUserFacingError(error, "請檢查 Project URL、anon key、網絡及 SQL/RLS 設定。");
    for (const storeKey of Object.keys(stores)) {
      setStoreStatus(storeKey, msg("status.store.error"), message, false);
    }
  }
}

document.querySelector("#language-toggle").addEventListener("click", () => {
  window.OpenCatchI18n.toggle();
  for (const [storeKey, status] of storeStatuses) {
    setStoreStatus(storeKey, status.title, status.description, status.connected);
  }
  for (const [element, status] of messageStatuses) {
    setMessage(element, status.message, status.isError);
  }
  renderAll();
  renderPhotoPreview();
});

renderAll();
initializeStorage();
