'use strict';
// Shortcuts work even when the call is not the tab in front.
chrome.commands.onCommand.addListener(async cmd => {
  for (const t of await chrome.tabs.query({})) chrome.tabs.sendMessage(t.id, { cmd }).catch(() => {});
});
