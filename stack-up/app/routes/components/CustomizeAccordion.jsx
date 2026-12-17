/* eslint-disable react/prop-types */

/**
 * Reusable collapsible accordion section for widget customization controls.
 */
export default function CustomizeAccordion({
  title,
  icon,
  expanded,
  onToggle,
  children,
}) {
  return (
    <s-section>
      <s-grid
        gridTemplateColumns="1fr auto"
        gap="base"
        alignItems="center"
        onClick={onToggle}
        style={{ cursor: "pointer", userSelect: "none" }}
      >
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-icon type={icon} size="small" />
          <s-heading size="small">{title}</s-heading>
        </s-stack>
        <s-button
          accessibilityLabel={`Toggle ${title} section`}
          variant="tertiary"
          tone="neutral"
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
          icon={expanded ? "chevron-up" : "chevron-down"}
        />
      </s-grid>

      {expanded && (
        <>
          <s-box paddingBlock="small">
            <s-divider />
          </s-box>
          {children}
        </>
      )}
    </s-section>
  );
}

