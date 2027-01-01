import type { RingsMapId } from '../../core/rings/constants.ts';

/** The in-engine screenshot of a world (`public/rings/`): on its map card, and behind the layout editor. */
export const mapImage = (map: RingsMapId): string => `${import.meta.env.BASE_URL}rings/${map}.jpg`;
