
require("dotenv").config();

const {
  Client,
  GatewayIntentBits
} = require("discord.js");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages
  ]
});

// Replace with your indie-showcase channel ID
const TARGET_CHANNEL_ID = "1530298104534794320";

// Replace this with your actual channel guidelines when ready
const RULES_MESSAGE = `
📌 **Indie Showcase — Thread Guidelines**

• Keep discussion focused on the showcased game or project.
• Be respectful and constructive.
• Avoid spam and unrelated promotion.
• Follow the server rules.

Thanks for sharing your work!
`;

client.once("ready", () => {
  console.log(`ThrowTabs Manager is online as ${client.user.tag}`);
  client.user.setActivity("ThrowTabs Community");
});

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.channelId !== TARGET_CHANNEL_ID) return;

  console.log(`New showcase post by ${message.author.username}`);

  // Add reactions
  for (const emoji of ["👍", "👎", "⭐"]) {
    try {
      await message.react(emoji);
    } catch (error) {
      console.error(`Could not add ${emoji}:`, error.message);
    }
  }

  // Create a thread attached to the message
  try {
    const thread = await message.startThread({
      name: `Discussion - ${message.author.username}`.slice(0, 100),
      autoArchiveDuration: 1440
    });

    await thread.send(RULES_MESSAGE);

    console.log(`Thread created: ${thread.name}`);
  } catch (error) {
    console.error("Could not create thread:", error.message);
  }
});

client.login(process.env.DISCORD_TOKEN);
