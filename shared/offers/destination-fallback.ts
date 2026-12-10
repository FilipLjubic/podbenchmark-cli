import type { Destination } from "../kernel/enums";

/**
 * Geographic-proximity fallback chains per destination.
 * Order: closest markets first, furthest last.
 */
export const DESTINATION_FALLBACK_ORDER: Record<Destination, Destination[]> = {
	US: ["CA", "GB", "DE", "AU"],
	GB: ["DE", "CA", "US", "AU"],
	DE: ["GB", "CA", "US", "AU"],
	AU: ["GB", "DE", "CA", "US"],
	CA: ["US", "GB", "DE", "AU"],
};
