/* =========================================================
   SERVICE: User Activity Service

   PURPOSE:
   Maintains the latest known login timestamp for testing
   users and derives an inactivity-review status.

   BUSINESS MEANING:
   The same Last Login reference is used by the Ambassador,
   BU Lead and Programme Lead views so activity status is
   consistent across the platform.

   INPUTS:
   User ID, optional fallback timestamp.

   OUTPUTS:
   Last-login timestamp, days since login and activity status.

   BUSINESS RULE:
   60 days without a login triggers "Needs inactivity review".
   This does NOT automatically offboard or deactivate a user.
   A BU Lead / Programme Lead must verify the reason first.

   STORAGE:
   Browser localStorage for this testing environment only.

   PRODUCTION TARGET:
   Enterprise identity / authentication audit source.

   CHANGE IMPACT:
   Affects My Status, Ambassador population and lifecycle
   monitoring.
========================================================= */

export const INACTIVITY_REVIEW_DAYS = 60;
const loginDates = new Map(); // non-persistent rendering state, populated from authenticated API
export function hydrateLastLogin(userId,when){if(userId&&when)loginDates.set(userId,when);}
export function clearLoginActivity(){loginDates.clear();}
export function recordLogin(userId,timestamp=new Date().toISOString()){
  // Timestamp is written by the backend during authentication, not by the browser.
  if(userId)loginDates.set(userId,timestamp);
  return timestamp;
}
export function getLastLogin(userId,fallback=""){
  return loginDates.get(userId)||fallback||"";
}

export function daysSinceLogin(
  timestamp
) {
  if (!timestamp) return null;

  const value =
    new Date(timestamp);

  if (
    Number.isNaN(
      value.getTime()
    )
  ) {
    return null;
  }

  return Math.max(
    0,
    Math.floor(
      (
        Date.now() -
        value.getTime()
      ) /
      86400000
    )
  );
}

export function getActivityStatus(
  timestamp
) {
  const days =
    daysSinceLogin(timestamp);

  if (days === null) {
    return {
      label: "No login recorded",
      state: "unknown",
      days: null
    };
  }

  if (
    days >
    INACTIVITY_REVIEW_DAYS
  ) {
    return {
      label: "Needs inactivity review",
      state: "review",
      days
    };
  }

  return {
    label: "Active",
    state: "active",
    days
  };
}

export function formatLastLogin(
  timestamp
) {
  if (!timestamp) {
    return "No login recorded";
  }

  const date =
    new Date(timestamp);

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return "No login recorded";
  }

  return date.toLocaleString(
    undefined,
    {
      dateStyle: "medium",
      timeStyle: "short"
    }
  );
}
