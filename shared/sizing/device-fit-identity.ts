import { createClosedStringLookup } from "../kernel/closed-string-lookup";
import { captureGroup } from "../kernel/required";

/**
 * A device-fit token's brand and model ("iphone-16-pro" is Apple iPhone 16
 * Pro). The profile builder stores this identity as fit evidence, and size
 * labels name a device model with it, so both read the token the same way.
 */
type DeviceIdentity = {
	brand: string;
	model: string;
	system: "e-reader" | "earphones" | "laptop" | "phone" | "tablet" | "watch";
	compatibilitySet?: string[];
};

const REVIEWED_DEVICE_COMPATIBILITY_SET_IDENTITIES = {
	"apple-airpods-1-2": {
		brand: "Apple",
		model: "AirPods 1 / 2",
		system: "earphones",
		compatibilitySet: ["AirPods 1", "AirPods 2"],
	},
	"google-pixel-9-9-pro": {
		brand: "Google",
		model: "Pixel 9 / 9 Pro",
		system: "phone",
		compatibilitySet: ["Pixel 9", "Pixel 9 Pro"],
	},
	"google-pixel-10-10-pro": {
		brand: "Google",
		model: "Pixel 10 / 10 Pro",
		system: "phone",
		compatibilitySet: ["Pixel 10", "Pixel 10 Pro"],
	},
	"samsung-galaxy-a52-a52s": {
		brand: "Samsung",
		model: "Galaxy A52 / A52s",
		system: "phone",
		compatibilitySet: ["Galaxy A52", "Galaxy A52s"],
	},
	"samsung-galaxy-z-flip-6-z-flip-7-fe": {
		brand: "Samsung",
		model: "Galaxy Z Flip 6 / Z Flip 7 FE",
		system: "phone",
		compatibilitySet: ["Galaxy Z Flip 6", "Galaxy Z Flip 7 FE"],
	},
	"xiaomi-11t-11t-pro": {
		brand: "Xiaomi",
		model: "Xiaomi 11T / 11T Pro",
		system: "phone",
		compatibilitySet: ["Xiaomi 11T", "Xiaomi 11T Pro"],
	},
	"xiaomi-12t-12t-pro": {
		brand: "Xiaomi",
		model: "Xiaomi 12T / 12T Pro",
		system: "phone",
		compatibilitySet: ["Xiaomi 12T", "Xiaomi 12T Pro"],
	},
	"xiaomi-13t-13t-pro": {
		brand: "Xiaomi",
		model: "Xiaomi 13T / 13T Pro",
		system: "phone",
		compatibilitySet: ["Xiaomi 13T", "Xiaomi 13T Pro"],
	},
} satisfies Readonly<Record<string, DeviceIdentity>>;

const lookupReviewedDeviceCompatibilitySet = createClosedStringLookup(
	REVIEWED_DEVICE_COMPATIBILITY_SET_IDENTITIES,
);

const REVIEWED_IPHONE_COMPATIBILITY_SET_MODELS = {
	"5-5s-5se": ["iPhone 5", "iPhone 5S", "iPhone SE"],
	"6-6s": ["iPhone 6", "iPhone 6S"],
	"6-6s-plus": ["iPhone 6 Plus", "iPhone 6S Plus"],
	"7-plus-8-plus": ["iPhone 7 Plus", "iPhone 8 Plus"],
	"7-8-se": ["iPhone 7", "iPhone 8", "iPhone SE"],
	"12-12-pro": ["iPhone 12", "iPhone 12 Pro"],
	"x-xs": ["iPhone X", "iPhone XS"],
} as const satisfies Readonly<Record<string, readonly string[]>>;

const lookupReviewedIphoneCompatibilitySet = createClosedStringLookup(
	REVIEWED_IPHONE_COMPATIBILITY_SET_MODELS,
);

export function deviceIdentityFromToken(token: string): DeviceIdentity | null {
	const reviewedSet = lookupReviewedDeviceCompatibilitySet(token);
	if (reviewedSet) {
		return {
			...reviewedSet,
			compatibilitySet: reviewedSet.compatibilitySet
				? [...reviewedSet.compatibilitySet]
				: undefined,
		};
	}
	if (token.startsWith("iphone-")) {
		const compatibilitySet = iphoneCompatibilitySetFromToken(
			token.slice("iphone-".length),
		);
		if (compatibilitySet) {
			return {
				brand: "Apple",
				model: compatibilitySet.join(" / "),
				system: "phone",
				compatibilitySet,
			};
		}
		return {
			brand: "Apple",
			model: `iPhone ${titleizeDeviceToken(token.slice("iphone-".length))}`,
			system: "phone",
		};
	}
	if (token.startsWith("samsung-galaxy-buds-")) {
		return {
			brand: "Samsung",
			model: `Galaxy Buds ${titleizeDeviceToken(token.slice("samsung-galaxy-buds-".length))}`,
			system: "earphones",
		};
	}
	if (token.startsWith("samsung-galaxy-")) {
		return {
			brand: "Samsung",
			model: `Galaxy ${titleizeDeviceToken(token.slice("samsung-galaxy-".length))}`,
			system: "phone",
		};
	}
	return (
		googleOrAmazonDeviceIdentity(token) ??
		appleAccessoryDeviceIdentity(token) ??
		otherPhoneBrandDeviceIdentity(token)
	);
}

function googleOrAmazonDeviceIdentity(token: string): DeviceIdentity | null {
	if (token.startsWith("google-pixel")) {
		const suffix = token.slice("google-pixel".length).replace(/^-/, "");
		return {
			brand: "Google",
			model: suffix ? `Pixel ${titleizeDeviceToken(suffix)}` : "Pixel",
			system: "phone",
		};
	}
	if (token.startsWith("amazon-kindle-")) {
		return {
			brand: "Amazon",
			model: `Kindle ${titleizeDeviceToken(token.slice("amazon-kindle-".length))}`,
			system: "e-reader",
		};
	}
	return null;
}

function appleAccessoryDeviceIdentity(token: string): DeviceIdentity | null {
	if (token.startsWith("apple-watch-")) {
		return { brand: "Apple", model: `Apple Watch ${token.slice("apple-watch-".length)}`, system: "watch" };
	}
	if (token.startsWith("apple-airpods")) {
		const suffix = token.slice("apple-airpods".length).replace(/^-/, "");
		return {
			brand: "Apple",
			model: suffix ? `AirPods ${titleizeDeviceToken(suffix)}` : "AirPods",
			system: "earphones",
		};
	}
	if (token.startsWith("apple-macbook-")) {
		return {
			brand: "Apple",
			model: `MacBook ${titleizeDeviceToken(token.slice("apple-macbook-".length))}`,
			system: "laptop",
		};
	}
	if (token.startsWith("apple-ipad-")) {
		return {
			brand: "Apple",
			model: `iPad ${titleizeDeviceToken(token.slice("apple-ipad-".length))}`,
			system: "tablet",
		};
	}
	return null;
}

function otherPhoneBrandDeviceIdentity(token: string): DeviceIdentity | null {
	if (token.startsWith("oneplus-")) {
		return {
			brand: "OnePlus",
			model: `OnePlus ${titleizeDeviceToken(token.slice("oneplus-".length))}`,
			system: "phone",
		};
	}
	if (token.startsWith("xiaomi-")) {
		return {
			brand: "Xiaomi",
			model: `Xiaomi ${titleizeDeviceToken(token.slice("xiaomi-".length))}`,
			system: "phone",
		};
	}
	return null;
}

function iphoneCompatibilitySetFromToken(token: string): string[] | null {
	const reviewedModels = lookupReviewedIphoneCompatibilitySet(token);
	if (reviewedModels) return [...reviewedModels];

	const parts = token.split("-").filter(Boolean);
	const models: string[] = [];
	let index = 0;
	while (index < parts.length) {
		const parsed = parseIphoneModelToken(parts, index);
		if (!parsed) return null;
		models.push(parsed.model);
		index = parsed.nextIndex;
	}
	return models.length >= 2 ? models : null;
}

function parseIphoneModelToken(
	parts: readonly string[],
	index: number,
): { model: string; nextIndex: number } | null {
	const part = parts[index];
	if (!part) return null;
	if (part === "se") return { model: "iPhone SE", nextIndex: index + 1 };
	if (part === "x" || part === "xr" || part === "xs") {
		const hasMax = parts[index + 1] === "max";
		return {
			model: `iPhone ${titleizeDeviceToken(hasMax ? `${part}-max` : part)}`,
			nextIndex: index + (hasMax ? 2 : 1),
		};
	}
	const compactMatch = part.match(/^(\d+)(s|se)$/i);
	if (compactMatch) {
		return {
			model: `iPhone ${compactMatch[1]}${captureGroup(compactMatch, 2).toUpperCase()}`,
			nextIndex: index + 1,
		};
	}
	if (!/^\d+$/.test(part)) return null;
	let nextIndex = index + 1;
	let suffix = "";
	const next = parts[nextIndex];
	if (next && ["s", "se", "air", "mini", "plus"].includes(next)) {
		suffix = next;
		nextIndex += 1;
	} else if (next === "pro") {
		suffix = parts[nextIndex + 1] === "max" ? "pro-max" : "pro";
		nextIndex += suffix === "pro-max" ? 2 : 1;
	}
	return {
		model: `iPhone ${titleizeDeviceToken([part, suffix].filter(Boolean).join("-"))}`,
		nextIndex,
	};
}

function titleizeDeviceToken(value: string): string {
	return value
		.split("-")
		.filter(Boolean)
		.map(part => {
			const tSeries = /^(\d+)t$/i.exec(part);
			if (tSeries) return `${tSeries[1]}T`;
			if (/^\d/.test(part)) return part;
			if (part.length <= 2) return part.toUpperCase();
			return part.charAt(0).toUpperCase() + part.slice(1);
		})
		.join(" ");
}

