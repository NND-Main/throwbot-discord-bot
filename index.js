require("dotenv").config();

const { Client, GatewayIntentBits, ActivityType } = require("discord.js");

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

client.once("ready", () => {
  console.log("Hello World! ThrowTabs Manager is online.");

  client.user.setActivity("Hello World!", {
    type: ActivityType.Playing
  });
});

client.login(process.env.DISCORD_TOKEN);