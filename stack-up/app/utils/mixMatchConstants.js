/**
 * Default widget settings for Mix & Match builder.
 * Client and server safe.
 */
export const DEFAULT_MIX_MATCH_WIDGET_SETTINGS = {
  content: {
    heading: "{widgettitle}",
    subheading: "Select your favorite items to fill your box",
    buttonText: "Add Box to Cart ({current}/{max})",
    emptySlotText: "Select an item",
    completedMessage: "🎉 Box complete! Bundle discount applied at checkout.",
  },
  styles: {
    cardSurface: "#ffffff",
    borderColor: "#e5e7eb",
    borderWidth: 1,
    borderRadius: 14,
    primaryColor: "#111827",
    badgeBg: "#ede9fe",
    badgeTextColor: "#6366f1",
    slotBg: "#f9fafb",
    slotBorderColor: "#d1d5db",
    progressColor: "#10b981",
    buttonBg: "#111827",
    buttonTextColor: "#ffffff",
  },
  display: {
    showWidgetTitle: true,
    showSubheading: true,
    showTierPills: true,
    showProgressBar: true,
    showSlotNumbers: true,
    showItemThumbnails: true,
    showSavingsPill: true,
    showAddToCart: true,
  },
};

