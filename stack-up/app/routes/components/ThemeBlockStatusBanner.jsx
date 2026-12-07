/* eslint-disable react/prop-types */

/**
 * ThemeBlockStatusBanner Component
 * Shows a banner prompting the merchant to add the required Theme App Block if not already added.
 */
export default function ThemeBlockStatusBanner({
  isBlockAdded = false,
  deepLinkUrl = "",
  blockName = "Widget",
  description = "Offer widget",
}) {
  if (isBlockAdded) {
    return null;
  }

  return (
    <s-banner
      tone="info"
      heading={`Add the "${blockName}" block to your theme`}
    >
      <s-paragraph>
        To display this {description} on your storefront, please add the app block to your theme in the Theme Editor (under <strong>Template → Add block → Apps → {blockName}</strong>).
      </s-paragraph>
      {deepLinkUrl && (
        <s-button
          slot="secondary-actions"
          href={deepLinkUrl}
          target="_blank"
          icon="external"
        >
          Add Block in Theme Editor
        </s-button>
      )}
    </s-banner>
  );
}
