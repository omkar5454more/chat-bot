// Plans set the caps for each bot. Edit freely; a bot can also override any value
// from the admin dashboard (Settings > Limits).
//   clipMaxSeconds     longest single video you can upload
//   videoMinutes       total minutes of video stored for the bot
//   voiceMinutes       minutes of avatar speech per calendar month
//   messages           visitor messages per calendar month
//   sttMinutes         minutes of visitor voice input transcribed per month
module.exports = {
  starter: { label: 'Starter', clipMaxSeconds: 90, videoMinutes: 15, voiceMinutes: 60, messages: 2000, sttMinutes: 30 },
  growth: { label: 'Growth', clipMaxSeconds: 180, videoMinutes: 60, voiceMinutes: 300, messages: 10000, sttMinutes: 150 },
  studio: { label: 'Studio', clipMaxSeconds: 600, videoMinutes: 240, voiceMinutes: 1500, messages: 50000, sttMinutes: 600 },
};
