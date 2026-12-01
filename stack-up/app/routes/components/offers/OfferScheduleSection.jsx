/* eslint-disable react/prop-types */
import { useMemo } from "react";
import { generateTimeOptions } from "../../../utils/timezone";

/**
 * Shared Active dates / schedule section used across all discount Create & Edit pages.
 */
export default function OfferScheduleSection({
  heading = "Active dates",
  shopTimezone,
  timezoneAbbr,
  todayStr,
  minStartDate,
  startsAtDate,
  onStartsAtDateChange,
  startsAtTime,
  onStartsAtTimeChange,
  hasEndDate,
  onHasEndDateChange,
  endsAtDate,
  onEndsAtDateChange,
  endsAtTime,
  onEndsAtTimeChange,
  timeOptions: providedTimeOptions,
  startTimeOptions: providedStartTimeOptions,
  endTimeOptions: providedEndTimeOptions,
}) {
  const defaultTimeOptions = useMemo(
    () =>
      providedTimeOptions ||
      (!providedStartTimeOptions || !providedEndTimeOptions ? generateTimeOptions() : []),
    [providedTimeOptions, providedStartTimeOptions, providedEndTimeOptions]
  );
  const startTimeOptions = providedStartTimeOptions || defaultTimeOptions;
  const endTimeOptions = providedEndTimeOptions || defaultTimeOptions;

  const startAllow = minStartDate ? `${minStartDate}--` : undefined;
  const endAllow = startsAtDate || todayStr ? `${startsAtDate || todayStr}--` : undefined;

  return (
    <s-section heading={heading}>
      <s-stack gap="base">
        {shopTimezone && (
          <s-paragraph tone="subdued">
            Times are based on your store timezone ({shopTimezone}).
          </s-paragraph>
        )}
        <s-grid gridTemplateColumns="repeat(2, 1fr)" gap="base">
          <s-grid-item gridColumn="span 1">
            <s-date-field
              label="Start date"
              value={startsAtDate || ""}
              allow={startAllow}
              onChange={(e) => onStartsAtDateChange(e.target.value)}
            ></s-date-field>
          </s-grid-item>

          <s-grid-item gridColumn="span 1">
            <s-select
              label={`Start time (${timezoneAbbr})`}
              value={startsAtTime}
              onChange={(e) => onStartsAtTimeChange(e.target.value)}
            >
              {startTimeOptions.map((opt) => (
                <s-option key={opt.value} value={opt.value}>
                  {opt.label}
                </s-option>
              ))}
            </s-select>
          </s-grid-item>

          <s-grid-item gridColumn="span 2">
            <s-checkbox
              label="Set end date"
              checked={hasEndDate}
              onChange={(e) => {
                const checked = e.currentTarget.checked;
                onHasEndDateChange(checked);
                if (!checked) {
                  onEndsAtDateChange("");
                  onEndsAtTimeChange("23:59:59");
                }
              }}
            ></s-checkbox>
          </s-grid-item>

          {hasEndDate && (
            <>
              <s-grid-item gridColumn="span 1">
                <s-date-field
                  label="End date"
                  value={endsAtDate || ""}
                  allow={endAllow}
                  onChange={(e) => onEndsAtDateChange(e.target.value)}
                ></s-date-field>
              </s-grid-item>

              <s-grid-item gridColumn="span 1">
                <s-select
                  label={`End time (${timezoneAbbr})`}
                  value={endsAtTime}
                  onChange={(e) => onEndsAtTimeChange(e.target.value)}
                >
                  {endTimeOptions.map((opt) => (
                    <s-option key={opt.value} value={opt.value}>
                      {opt.label}
                    </s-option>
                  ))}
                </s-select>
              </s-grid-item>
            </>
          )}
        </s-grid>
      </s-stack>
    </s-section>
  );
}

