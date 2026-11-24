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
      tone="warning"
      heading={`Add the "${blockName}" block to your theme`}
    >
      <s-stack gap="small-200">
        <s-paragraph>
          To display this {description} on your storefront, please add the app block to your theme in the Theme Editor (under <strong>Template → Add block → Apps → {blockName}</strong>).
        </s-paragraph>
        {deepLinkUrl && (
          <s-stack direction="inline" gap="small-200">
            <s-button
              variant="primary"
              href={deepLinkUrl}
              target="_blank"
              icon="external"
            >
              Add Block in Theme Editor
            </s-button>
          </s-stack>
        )}
      </s-stack>
    </s-banner>
  );
}
