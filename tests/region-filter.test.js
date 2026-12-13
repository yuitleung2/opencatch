// Load this script in the OpenCatch page to check region inference without changing shop data.
"use strict";

for (const [address, expected] of [
  ["香港仔珍寶商場", "hong-kong"],
  ["Central, Hong Kong Island", "hong-kong"],
  ["九龍灣麗晶商場", "kowloon"],
  ["Mong Kok, Kowloon", "kowloon"],
  ["上水中心", "new-territories"],
  ["將軍澳寶琳", "new-territories"],
  ["新都城二期", "new-territories"],
  ["Tuen Mun", "new-territories"],
  ["Discovery Bay", "new-territories"],
  ["香港某商場", null],
  ["九龍及沙田", null],
  ["notcentral", null]
]) {
  const actual = regionForAddress(address);
  if (actual !== expected) {
    throw new Error(`Unexpected region for ${address}: ${actual}; expected ${expected}`);
  }
}
