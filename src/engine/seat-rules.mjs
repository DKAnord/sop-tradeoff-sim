export const SEAT_IDS = Object.freeze(['portfolio', 'sales', 'operations', 'logistics', 'customer']);
export const FOG_MODES = Object.freeze(['workshop_arc', 'siloed', 'integrated']);

export function isRoomFogActive(config = {}, monthIdx = 0) {
  if (config.fogOverride === 'fog') return true;
  if (config.fogOverride === 'clear') return false;
  if (config.fogMode === 'siloed') return true;
  if (config.fogMode === 'integrated') return false;
  const horizon = Number(config?.horizonMonths) === 6 ? 6 : 12;
  return monthIdx < Math.floor(horizon / 2);
}

export const rationale = (id, label, text) => Object.freeze({ id, label, text });
export const defineSeat = (id, seatNum, stageNum, title, shortTitle, ownedKeys, leversSummary, mandate, blindSpotSummary, rationales) =>
  Object.freeze({ id, seatNum, stageNum, title, shortTitle, ownedKeys: Object.freeze(ownedKeys), leversSummary, mandate, blindSpotSummary, rationales: Object.freeze(rationales) });
export const freezeSeatMap = (obj) => {
  Object.defineProperty(obj, Symbol.iterator, {
    value: function* iterateSeats() { for (const k of SEAT_IDS) yield obj[k]; },
    enumerable: false,
  });
  return Object.freeze(obj);
};
