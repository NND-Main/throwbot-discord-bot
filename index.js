
require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  EmbedBuilder
} = require("discord.js");

const cron = require("node-cron");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

// Channel IDs
const TARGET_CHANNEL_ID = "1530298600142405632";
const FEATURED_CHANNEL_ID = "1577515044256751767";

// Settings
const MINIMUM_STARS = 10;
const MAX_ATTACHMENT_SIZE = 8 * 1024 * 1024; // 8 MB total per post

const RULES_MESSAGE = `
This is a thread to discuss the creation. Make sure to follow the channel guidelines and server rules.
`;

let reportRunning = false;

// ------------------------------------
// NORMAL SHOWCASE POST HANDLING
// ------------------------------------

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.channelId !== TARGET_CHANNEL_ID) return;

  console.log(`New showcase post by ${message.author.username}`);

  // Add reactions
  for (const emoji of ["⭐", "🤷", "👎"]) {
    try {
      await message.react(emoji);
    } catch (error) {
      console.error(`Could not add ${emoji}:`, error.message);
    }
  }

  // Create discussion thread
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

// ------------------------------------
// MONTHLY REPORT DATE
// ------------------------------------

function getPreviousMonth() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "numeric"
  }).formatToParts(new Date());

  const year = Number(parts.find(p => p.type === "year").value);
  const month = Number(parts.find(p => p.type === "month").value);

  const previous = new Date(Date.UTC(year, month - 2, 1));

  const reportYear = previous.getUTCFullYear();
  const reportMonth = previous.getUTCMonth() + 1;

  const monthKey =
    `${reportYear}-${String(reportMonth).padStart(2, "0")}`;

  const start = new Date(
    Date.UTC(reportYear, reportMonth - 1, 1) - 330 * 60 * 1000
  );

  const end = new Date(
    Date.UTC(reportYear, reportMonth, 1) - 330 * 60 * 1000
  );

  const label = new Intl.DateTimeFormat("en", {
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  }).format(new Date(Date.UTC(reportYear, reportMonth - 1, 1)));

  return { monthKey, start, end, label };
}

// ------------------------------------
// CHECK WHETHER MONTH WAS REPORTED
// ------------------------------------

async function wasAlreadyReported(channel, monthKey) {
  const marker = `throwtabs-monthly-report:${monthKey}`;

  const messages = await channel.messages.fetch({ limit: 100 });

  return messages.some(message =>
    message.embeds.some(embed =>
      embed.footer?.text === marker
    )
  );
}

// ------------------------------------
// FETCH SHOWCASE POSTS FROM LAST MONTH
// ------------------------------------

async function getQualifiedPosts(channel, start, end) {
  const qualified = [];

  let before;
  let keepGoing = true;

  while (keepGoing) {
    const batch = await channel.messages.fetch({
      limit: 100,
      ...(before ? { before } : {})
    });

    if (batch.size === 0) break;

    for (const message of batch.values()) {
      if (message.createdTimestamp < start.getTime()) {
        keepGoing = false;
        break;
      }

      if (
        message.createdTimestamp >= end.getTime() ||
        message.author.bot
      ) {
        continue;
      }

      const starReaction = message.reactions.cache.find(
        reaction => reaction.emoji.name === "⭐"
      );

      if (!starReaction) continue;

      try {
        const users = await starReaction.users.fetch({ limit: 100 });

        const uniqueStars = users.filter(user => !user.bot).size;

        if (uniqueStars >= MINIMUM_STARS) {
          qualified.push({
            message,
            starCount: uniqueStars
          });
        }
      } catch (error) {
        console.error(
          `Could not check stars on ${message.id}:`,
          error.message
        );
      }
    }

    before = batch.last()?.id;

    if (!before || batch.size < 100) break;
  }

  // Highest star count first; no leaderboard is published
  qualified.sort((a, b) => b.starCount - a.starCount);

  return qualified;
}

// ------------------------------------
// COPY ORIGINAL ATTACHMENTS
// ------------------------------------

async function prepareAttachments(message) {
  const files = [];
  let totalSize = 0;
  let imageName = null;

  for (const [index, attachment] of [...message.attachments.values()].entries()) {
    if (
      attachment.size &&
      totalSize + attachment.size > MAX_ATTACHMENT_SIZE
    ) {
      console.log(`Skipping oversized attachment: ${attachment.name}`);
      continue;
    }

    try {
      const response = await fetch(attachment.url);

      if (!response.ok) {
        console.error(`Could not download ${attachment.name}`);
        continue;
      }

      const buffer = Buffer.from(await response.arrayBuffer());

      if (totalSize + buffer.length > MAX_ATTACHMENT_SIZE) {
        console.log(`Skipping oversized attachment: ${attachment.name}`);
        continue;
      }

      const safeName = (attachment.name || "attachment")
        .replace(/[^a-zA-Z0-9._-]/g, "_");

      const fileName = `${index + 1}-${safeName}`;

      files.push({
        attachment: buffer,
        name: fileName
      });

      totalSize += buffer.length;

      if (
        !imageName &&
        attachment.contentType?.startsWith("image/")
      ) {
        imageName = fileName;
      }
    } catch (error) {
      console.error(
        `Attachment copy failed (${attachment.name}):`,
        error.message
      );
    }
  }

  return { files, imageName };
}

// ------------------------------------
// PUBLISH INDIVIDUAL FEATURED POSTS
// ------------------------------------

async function publishFeaturedPost(
  featuredChannel,
  item,
  monthLabel,
  marker
) {
  const { message, starCount } = item;

  const { files, imageName } = await prepareAttachments(message);

  const embed = new EmbedBuilder()
    .setColor(0x0AA6DB)
    .setAuthor({
      name: message.author.username,
      iconURL: message.author.displayAvatarURL()
    })
    .setTitle("Community Featured Project")
    .setURL(message.url)
    .setDescription(
      message.content?.slice(0, 4000) ||
      "Shared a project in #indie-showcase."
    )
    .addFields(
      {
        name: "Community appreciation",
        value: `⭐ ${starCount} unique stars`,
        inline: true
      },
      {
        name: "Original post",
        value: `[View showcase post](${message.url})`,
        inline: true
      }
    )
    .setFooter({
      text: marker || `Monthly highlight · ${monthLabel}`
    })
    .setTimestamp(message.createdAt);

  if (imageName) {
    embed.setImage(`attachment://${imageName}`);
  }

  await featuredChannel.send({
    embeds: [embed],
    files
  });

  console.log(`Featured: ${message.id} (${starCount} stars)`);
}

// ------------------------------------
// MONTHLY REPORT
// ------------------------------------

async function runMonthlyReport() {
  if (reportRunning) return;

  reportRunning = true;

  try {
    const sourceChannel = await client.channels.fetch(TARGET_CHANNEL_ID);
    const featuredChannel = await client.channels.fetch(FEATURED_CHANNEL_ID);

    if (!sourceChannel || !featuredChannel) {
      throw new Error("Could not find one or both configured channels.");
    }

    const { monthKey, start, end, label } = getPreviousMonth();

    if (await wasAlreadyReported(featuredChannel, monthKey)) {
      console.log(`${label} has already been reported.`);
      return;
    }

    console.log(`Checking showcase posts for ${label}...`);

    const qualified = await getQualifiedPosts(
      sourceChannel,
      start,
      end
    );

    if (qualified.length === 0) {
      console.log(`No projects reached ${MINIMUM_STARS} stars in ${label}.`);
      return;
    }

    console.log(`${qualified.length} projects qualified for featuring.`);

    for (let i = 0; i < qualified.length; i++) {
      const marker =
        i === qualified.length - 1
          ? `throwtabs-monthly-report:${monthKey}`
          : `Monthly highlight · ${label}`;

      await publishFeaturedPost(
        featuredChannel,
        qualified[i],
        label,
        marker
      );
    }

    console.log(`Monthly report completed for ${label}.`);

  } catch (error) {
    console.error("Monthly report failed:", error);
  } finally {
    reportRunning = false;
  }
}

// ------------------------------------
// BOT STARTUP
// ------------------------------------

client.once("ready", async () => {
  console.log(`ThrowTabs Manager is online as ${client.user.tag}`);

  client.user.setActivity("Helping the community");

  // Run at 9 AM IST on the first day of every month
  cron.schedule("0 9 1 * *", runMonthlyReport, {
    timezone: "Asia/Kolkata"
  });

  // Catch up if the bot was offline during the scheduled run
  await runMonthlyReport();
});

client.login(process.env.DISCORD_TOKEN);
