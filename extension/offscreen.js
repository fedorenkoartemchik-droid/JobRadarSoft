// Hidden helper page: turns fetched HTML into job listings for the background worker.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg || msg.target !== "offscreen") return false;
  try {
    if (msg.type === "PARSE_LIST") reply({ jobs: JRX.parseList(msg.html, msg.url) });
    else if (msg.type === "PARSE_AD") reply({ desc: JRX.parseAd(msg.html) });
    else reply({});
  } catch (e) { reply({ error: String(e) }); }
  return false;
});
