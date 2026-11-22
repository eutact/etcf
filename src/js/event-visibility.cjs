// Select the last published edit, even when it is hidden or scheduled. Filtering
// hidden records here would unexpectedly bring an older poster back onto the site.
const eventQuery = `*[_type == "eventCard" && !(_id in path("drafts.**")) && !(_id in path("versions.**"))]
  | order(_updatedAt desc, _createdAt desc, _id asc)[0] {
    title, subtitle, description, date, time, venue,
    active, visibilityMode, showFrom, showUntil,
    reminderButtonText, registerURL, calendarTitle, calendarDescription,
    calendarLocation, calendarStartTime, calendarEndTime,
    image { asset->{ url } }
  }`;

function eventVisibility(event, now = Date.now()) {
  const hidden = { visible: false, nextChange: null };
  if (!event || event.active === false) return hidden;
  // Missing settings on existing documents retain the default manual behavior.
  if (!event.visibilityMode || event.visibilityMode === 'always') {
    return { visible: true, nextChange: null };
  }
  if (event.visibilityMode !== 'scheduled') return hidden;

  const from = event.showFrom ? Date.parse(event.showFrom) : null;
  const until = event.showUntil ? Date.parse(event.showUntil) : null;
  if ((from === null && until === null)
      || (from !== null && !Number.isFinite(from))
      || (until !== null && !Number.isFinite(until))
      || (from !== null && until !== null && until <= from)) return hidden;

  if (from !== null && now < from) return { visible: false, nextChange: from };
  if (until !== null && now >= until) return hidden;
  return { visible: true, nextChange: until };
}

module.exports = { eventQuery, eventVisibility };
