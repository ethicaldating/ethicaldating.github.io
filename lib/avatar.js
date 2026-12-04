// Illustrated faces, built by each person. Bundled into vendor/avatar.js with `npm run faces`.
import { createAvatar } from "@dicebear/core";
import * as toonHead from "@dicebear/toon-head";

const none = null;
export const OPTIONS = {
  Skin: ["ffdbc2", "f1c3a5", "d9a07a", "c68e7a", "b98e6a", "a36b4f", "7d4b34", "5c3829"],
  Hair: ["sideComed", "undercut", "spiky", "bun", none],
  "Hair colour": ["2c1b18", "0f0d0e", "5a3420", "a55728", "b58143", "e2c07a", "b9b3ad", "c4472b"],
  "Long hair": [none, "longStraight", "longWavy", "shoulderHigh", "neckHigh"],
  Beard: [none, "chin", "chinMoustache", "fullBeard", "moustacheTwirl", "longBeard"],
  Eyes: ["happy", "wide", "wink", "bow"],
  Smile: ["laugh", "smile"],
  Clothes: ["tShirt", "shirt", "turtleNeck", "openJacket", "dress"],
  "Clothes colour": ["e6235c", "ffffff", "2b7fff", "12a878", "ff8a1f", "7b4dff", "2a1636", "ffce2e"],
  Background: ["ff9fb5", "8fd0ff", "8be3c3", "ffb877", "c9b3ff", "ffe071"],
};
const COLOURS = ["Skin", "Hair colour", "Clothes colour", "Background"];
export const isColour = (part) => COLOURS.includes(part);

const pick = (values, part) => OPTIONS[part][(values[Object.keys(OPTIONS).indexOf(part)] ?? 0) % OPTIONS[part].length];
export const background = (values) => `#${pick(values, "Background")}`;
// A starting point: some hair, no beard.
export const random = () => Object.entries(OPTIONS).map(([part, o]) =>
  part === "Beard" ? 0 : Math.floor(Math.random() * (part === "Hair" ? o.length - 1 : o.length)));

/** An image address for a face. `values` is one number per option, so it can't carry anything else. */
export function face(values) {
  const some = (v) => ({ list: v ? [v] : [], chance: v ? 100 : 0 });
  const hair = some(pick(values, "Hair")), rear = some(pick(values, "Long hair")), beard = some(pick(values, "Beard"));
  const svg = createAvatar(toonHead, {
    seed: "x", skinColor: [pick(values, "Skin")], hairColor: [pick(values, "Hair colour")],
    ...(hair.chance && { hair: hair.list }), hairProbability: hair.chance,
    ...(rear.chance && { rearHair: rear.list }), rearHairProbability: rear.chance,
    ...(beard.chance && { beard: beard.list }), beardProbability: beard.chance,
    eyes: [pick(values, "Eyes")], eyebrows: ["raised"], mouth: [pick(values, "Smile")],
    clothes: [pick(values, "Clothes")], clothesColor: [pick(values, "Clothes colour")],
  }).toString();
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
