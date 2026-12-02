require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
} = require("discord.js");

const cron = require("node-cron");

// =====================================================
// CONFIGURATION
// =====================================================

const TARGET_CHANNEL_ID = "1530298600142405632";
const FEATURED_CHANNEL_ID = "1577515044256751767";
const ADMIN_CHANNEL_ID = "1577532682726932490";

const VERIFY_CHANNEL_ID = "1530742282121117857";

const MINIMUM_STARS = 10;
const MAX_ATTACHMENT_SIZE = 8 * 1024 * 1024;

const TIME_ZONE = "Asia/Kolkata";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel],
});

// Active DM conversations are kept in memory only.
const dmSessions = new Map();

const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

function refreshSessionTimeout(userId, channel) {
  const session = dmSessions.get(userId);
  if (!session) return;

  clearTimeout(session.timeout);

  session.timeout = setTimeout(async () => {
    if (dmSessions.get(userId) !== session) return;

    clearDMSession(userId);

    try {
      await channel.send(
        "⌛ Your conversation expired due to inactivity. Send me a message anytime to start again."
      );
    } catch (error) {
      console.error("Session timeout notification failed:", error);
    }
  }, SESSION_TIMEOUT_MS);

  session.timeout.unref?.();
}

function clearDMSession(userId) {
  const session = dmSessions.get(userId);

  if (session?.timeout) {
    clearTimeout(session.timeout);
  }

  dmSessions.delete(userId);
}

// Prevent overlapping monthly report runs.
let monthlyReportRunning = false;

// =====================================================
// BOT STATUS
// =====================================================

client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag}`);

  client.user.setActivity("Helping the community");




const verifyChannel = await client.channels.fetch(VERIFY_CHANNEL_ID);

if (verifyChannel?.isTextBased()) {
await verifyChannel.send({
  embeds: [
    new EmbedBuilder()
      .setColor(0x0AA6DB)
      .setTitle("💬 Need a hand?")
      .setDescription(
        "Once you're verified, you can DM **ThrowTabs Manager** if you need help finding the right channel to:\n\n" +
        "🎮 Share your game or creation\n" +
        "💻 Ask development questions\n" +
        "👥 Find collaborators or playtesters\n" +
        "🕹️ Join gaming discussions\n\n" +
        "You can also submit business or community opportunities for internal review.\n\n" +
        "Just send me a message anytime!"
      )
  ]
});
}






  // Catch up if the bot was offline when the monthly
  // report was scheduled.
  await runMonthlyReport();

  // First day of every month, at 9 AM IST.
  cron.schedule(
    "0 9 1 * *",
    async () => {
      await runMonthlyReport();
    },
    { timezone: TIME_ZONE }
  );

  console.log("Monthly featured-project scheduler started.");
});

// =====================================================
// INDIE SHOWCASE: REACTIONS + THREADS
// =====================================================

client.on("messageCreate", async (message) => {
  if (!message.guild) return;
  if (message.author.bot) return;
  if (message.channelId !== TARGET_CHANNEL_ID) return;

  try {
    // Add the three feedback reactions.
    for (const emoji of ["⭐", "🤷", "👎"]) {
      await message.react(emoji);
    }

    // Create a thread attached to the submitted creation.
    const thread = await message.startThread({
      name: `Discussion - ${message.author.username}`.slice(0, 100),
      autoArchiveDuration: 1440,
      reason: "Indie showcase discussion",
    });

    await thread.send(
      "This is a thread to discuss the creation. Make sure to follow the channel guidelines and server rules."
    );
  } catch (error) {
    console.error("Showcase reaction/thread error:", error);
  }
});

// =====================================================
// MONTHLY FEATURED PROJECTS
// =====================================================

function getPreviousMonthRange() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());

  const year = Number(parts.find((p) => p.type === "year").value);
  const month = Number(parts.find((p) => p.type === "month").value);

  const start = new Date(
    Date.UTC(year, month - 2, 1) - 330 * 60 * 1000
  );

  const end = new Date(
    Date.UTC(year, month - 1, 1) - 330 * 60 * 1000
  );

  const labelDate = new Date(Date.UTC(year, month - 2, 1));

  return {
    start,
    end,
    label: `${labelDate.getUTCFullYear()}-${String(
      labelDate.getUTCMonth() + 1
    ).padStart(2, "0")}`,
  };
}

async function wasMonthAlreadyReported(featuredChannel, monthLabel) {
  const marker = `throwtabs-featured:${monthLabel}`;

  try {
    const recentMessages = await featuredChannel.messages.fetch({
      limit: 100,
    });

    return recentMessages.some((message) =>
      message.content.includes(marker)
    );
  } catch (error) {
    console.error("Could not check featured report marker:", error);
    return false;
  }
}

async function fetchUniqueStarUsers(message) {
  const starReaction = message.reactions.cache.find(
    (reaction) => reaction.emoji.name === "⭐"
  );

  if (!starReaction) return [];

  try {
    const users = await starReaction.users.fetch({ limit: 100 });

    return users.filter((user) => !user.bot).map((user) => user.id);
  } catch (error) {
    console.error(
      `Could not fetch star users for message ${message.id}:`,
      error
    );

    return [];
  }
}

async function getQualifiedPosts(sourceChannel, start, end) {
  const qualified = [];
  let before;

  while (true) {
    const batch = await sourceChannel.messages.fetch({
      limit: 100,
      ...(before ? { before } : {}),
    });

    if (batch.size === 0) break;

    const messages = [...batch.values()];

    for (const message of messages) {
      const createdAt = message.createdAt;

      if (createdAt < start) continue;
      if (createdAt >= end) continue;
      if (message.author.bot) continue;

      const uniqueStarUsers = await fetchUniqueStarUsers(message);

      if (uniqueStarUsers.length >= MINIMUM_STARS) {
        qualified.push({
          message,
          starCount: uniqueStarUsers.length,
        });
      }
    }

    const oldestMessage = messages.reduce((oldest, current) =>
      current.createdTimestamp < oldest.createdTimestamp
        ? current
        : oldest
    );

    // Messages are returned newest first. Once we reach
    // the beginning of the reporting month, stop fetching.
    if (oldestMessage.createdAt < start) break;

    before = oldestMessage.id;
  }

  return qualified;
}

async function prepareAttachments(message) {
  const files = [];
  let totalSize = 0;

  for (const attachment of message.attachments.values()) {
    const size = attachment.size || 0;

    if (totalSize + size > MAX_ATTACHMENT_SIZE) {
      console.log(
        `Skipping attachment over the ${MAX_ATTACHMENT_SIZE / 1024 / 1024} MB combined limit: ${attachment.name}`
      );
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
        continue;
      }

      files.push({
        attachment: buffer,
        name: attachment.name || "attachment",
      });

      totalSize += buffer.length;
    } catch (error) {
      console.error(
        `Attachment download failed (${attachment.name}):`,
        error
      );
    }
  }

  return files;
}

function truncateText(text, maxLength) {
  if (!text) return "";

  if (text.length <= maxLength) return text;

  return `${text.slice(0, maxLength - 3)}...`;
}

async function publishFeaturedPost(featuredChannel, item) {
  const { message, starCount } = item;

  const files = await prepareAttachments(message);

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle("Community Featured Project")
    .setDescription(
      truncateText(
        message.content || "A community creation shared in the showcase.",
        4000
      )
    )
    .addFields(
      {
        name: "Creator",
        value: `${message.author}`,
        inline: true,
      },
      {
        name: "⭐ Unique Stars",
        value: String(starCount),
        inline: true,
      },
      {
        name: "Original Post",
        value: `[View original message](${message.url})`,
        inline: false,
      }
    )
    .setTimestamp(message.createdAt)
    .setFooter({ text: "ThrowTabs Community Featured" });

  // Use the first uploaded image as the embed image.
  const firstImage = files.find((file) =>
    /\.(png|jpe?g|gif|webp)$/i.test(file.name)
  );

  if (firstImage) {
    embed.setImage(`attachment://${firstImage.name}`);
  }

  await featuredChannel.send({
    embeds: [embed],
    files,
  });
}

async function runMonthlyReport() {
  if (monthlyReportRunning) return;

  monthlyReportRunning = true;

  try {
    const sourceChannel = await client.channels.fetch(TARGET_CHANNEL_ID);
    const featuredChannel = await client.channels.fetch(
      FEATURED_CHANNEL_ID
    );

    if (!sourceChannel || !featuredChannel) {
      console.error("Monthly report channels could not be found.");
      return;
    }

    const { start, end, label } = getPreviousMonthRange();

    const alreadyReported = await wasMonthAlreadyReported(
      featuredChannel,
      label
    );

    if (alreadyReported) {
      console.log(`Featured report for ${label} already exists.`);
      return;
    }

    console.log(`Scanning showcase posts for ${label}...`);

    const qualifiedPosts = await getQualifiedPosts(
      sourceChannel,
      start,
      end
    );

    if (qualifiedPosts.length === 0) {
      console.log(`No posts qualified for ${label}.`);
      return;
    }

    // Publish each qualifying creation separately.
    for (const item of qualifiedPosts) {
      try {
        await publishFeaturedPost(featuredChannel, item);
      } catch (error) {
        console.error(
          `Could not publish featured post ${item.message.id}:`,
          error
        );
      }
    }

    // Marker prevents the same month being reported again.
    await featuredChannel.send({
      content: `<!-- throwtabs-featured:${label} -->`,
    });

    console.log(
      `Published ${qualifiedPosts.length} featured project(s) for ${label}.`
    );
  } catch (error) {
    console.error("Monthly featured report failed:", error);
  } finally {
    monthlyReportRunning = false;
  }
}

// =====================================================
// DM MENU
// =====================================================

function getMainMenu() {
  return (
    "**👋 ThrowTabs Manager**\n\n" +
    "What would you like help with?\n\n" +
    "**1️⃣ 📍 Where should I post?**\n" +
    "Find the appropriate channel for your message.\n\n" +
    "**2️⃣ 🔎 Opportunity Evaluation**\n" +
    "Submit a business or community opportunity for internal review.\n\n" +
    "Reply with `1` or `2`."
  );
}

function getChannelMenu() {
  return (
    "**📍 Where should I post?**\n\n" +
    "Choose what you want to post:\n\n" +
    "**1️⃣ 🎮** Showcase my game, demo or creation\n" +
    "**2️⃣ 🏆** Game jam, hackathon or developer event\n" +
    "**3️⃣ 👥** Looking for developers, artists or collaborators\n" +
    "**4️⃣ 🧪** Looking for playtesters or beta testers\n" +
    "**5️⃣ 💻** Development question or technical discussion\n" +
    "**6️⃣ 🕹️** Looking for players, game nights or gaming discussion\n" +
    "**7️⃣ 💬** General conversation\n\n" +
    "Reply with a number from `1` to `7`."
  );
}

function getChannelRecommendation(choice) {
  const recommendations = {
    "1": {
      channel: "#indie-showcase",
      explanation:
        "Use this channel only to showcase games, demos, prototypes and other creations you developed yourself.",
    },
    "2": {
      channel: "#game-dev",
      explanation:
        "Use this for game jams, hackathons and game-development events.",
    },
    "3": {
      channel: "#game-dev",
      explanation:
        "Use this for finding developers, artists, teammates and collaborators.",
    },
    "4": {
      channel: "#game-dev",
      explanation:
        "Use this for playtester and beta-tester requests.",
    },
    "5": {
      channel: "#game-dev",
      explanation:
        "Use this for development questions, technical discussions and helpful feedback.",
    },
    "6": {
      channel: "#game-chat",
      explanation:
        "Use this for finding players, organizing game nights and general gaming discussion.",
    },
    "7": {
      channel: "#general",
      explanation:
        "Use this for general community conversation unrelated to the other channels.",
    },
  };

  return recommendations[choice] || null;
}

function getPostingReminder() {
  return (
    "⚠️ **Reminder:** This is only a channel recommendation, not approval to post. " +
    "Make sure your content follows the server rules and channel guidelines. " +
    "Only share relevant game-development content — no spam, unrelated promotion or invite links.\n\n" +
    "Please check before posting! 💙"
  );
}

// =====================================================
// OPPORTUNITY EVALUATION
// =====================================================

const HARD_REJECT_PATTERNS = [
  /\b(send|give|share)\s+(us\s+)?your\s+(password|login|credentials)\b/i,
  /\b(account|discord)\s+token\b/i,
  /\b(buy|purchase)\s+(fake\s+)?(members|followers|reviews)\b/i,
  /\b(mass\s+dm|mass\s+messaging|server\s+raid)\b/i,
  /\bguaranteed\s+profit\b/i,
  /\bdouble\s+your\s+money\b/i,
  /\bpay\s+upfront\s+to\s+unlock\s+(the\s+)?partnership\b/i,
];

const NEGATIVE_PATTERNS = [
  /\b(join|enter)\s+(our|my)\s+(discord\s+)?server\b/i,
  /\binvite\s+(your|your\s+server'?s?)\s+members\b/i,
  /\bmandatory\s+participation\b/i,
  /\bmust\s+participate\b/i,
  /\breciprocal\s+promotion\b/i,
  /\bpromote\s+us\s+in\s+exchange\b/i,
  /\bmultiple\s+(daily|weekly)\s+posts\b/i,
  /\b(daily|weekly)\s+advertisements?\b/i,
  /\bmanage\s+(our|the)\s+community\b/i,
  /\bfree\s+work\b/i,
  /\bwithout\s+compensation\b/i,
];

const POSITIVE_PATTERNS = [
  /\bpaid\s+sponsorship\b/i,
  /\bsponsorship\s+fee\b/i,
  /\bprize\s+pool\b/i,
  /\bcash\s+prizes?\b/i,
  /\bfunded\s+event\b/i,
  /\bgame\s+jam\b/i,
  /\bdeveloper\s+showcase\b/i,
  /\btargeted\s+audience\b/i,
  /\bpaid\s+promotion\b/i,
  /\bcommercial\s+partnership\b/i,
];

function evaluateOpportunity(data) {
  const combinedText = [
    data.party,
    data.offer,
    data.expectation,
    data.proposal,
  ]
    .filter(Boolean)
    .join("\n");

  const hardRejectMatches = HARD_REJECT_PATTERNS.filter((pattern) =>
    pattern.test(combinedText)
  );

  const negativeMatches = NEGATIVE_PATTERNS.filter((pattern) =>
    pattern.test(combinedText)
  );

  const positiveMatches = POSITIVE_PATTERNS.filter((pattern) =>
    pattern.test(combinedText)
  );

  let score = positiveMatches.length - negativeMatches.length * 2;

  let classification;

  if (hardRejectMatches.length > 0) {
    classification = "REJECT";
  } else if (!data.party || !data.offer || !data.expectation) {
    classification = "NEEDS MORE INFORMATION";
  } else if (score >= 2) {
    classification = "RECOMMENDED FOR REVIEW";
  } else if (score <= -2) {
    classification = "LOW PRIORITY";
  } else {
    classification = "NEEDS MORE INFORMATION";
  }

  return {
    classification,
    score,
    hardRejectMatches,
    negativeMatches,
    positiveMatches,
  };
}

function buildOpportunityReport(data, evaluation) {
  const typeLabel =
    data.type === "business"
      ? "A — Business Opportunity"
      : "B — Community Opportunity";

  const embed = new EmbedBuilder()
    .setColor(
      evaluation.classification === "REJECT"
        ? 0xed4245
        : evaluation.classification === "RECOMMENDED FOR REVIEW"
          ? 0x57f287
          : 0xfee75c
    )
    .setTitle("Opportunity Evaluation Submission")
    .setDescription(
      `**Internal assessment:** ${evaluation.classification}`
    )
    .addFields(
      {
        name: "Category",
        value: typeLabel,
        inline: false,
      },
      {
        name: "Submitted by",
        value: `<@${data.userId}> (${data.userTag})`,
        inline: false,
      },
      {
        name: "Other party / organizer",
        value: truncateText(data.party || "Not provided", 1000),
        inline: false,
      },
      {
        name: "What they're offering",
        value: truncateText(data.offer || "Not provided", 1000),
        inline: false,
      },
      {
        name: "What they expect in return",
        value: truncateText(data.expectation || "Not provided", 1000),
        inline: false,
      },
      {
        name: "Original proposal",
        value: truncateText(data.proposal || "Not provided", 1000),
        inline: false,
      },
      {
        name: "Evaluation indicators",
        value:
          `Positive: ${
            evaluation.positiveMatches.length
              ? evaluation.positiveMatches.map((p) => p.source).join(", ")
              : "None"
          }\n` +
          `Negative: ${
            evaluation.negativeMatches.length
              ? evaluation.negativeMatches.map((p) => p.source).join(", ")
              : "None"
          }\n` +
          `Hard reject: ${
            evaluation.hardRejectMatches.length
              ? evaluation.hardRejectMatches.map((p) => p.source).join(", ")
              : "None"
          }`,
        inline: false,
      }
    )
    .setTimestamp();

  return embed;
}

// =====================================================
// DM OPPORTUNITY FLOW
// =====================================================

async function startOpportunityFlow(message) {
  dmSessions.set(message.author.id, {
    step: "opportunity_type",
    userId: message.author.id,
    userTag: message.author.tag,
  });

  refreshSessionTimeout(message.author.id, message.channel);

  await message.reply(
"**🔎 Opportunity Evaluation**\n\n" +
"What kind of opportunity would you like us to review?\n\n" +
"**1️⃣ 💼 Business opportunity**\n" +
"Sponsorships, advertising, paid promotions or commercial partnerships involving ThrowTabs.\n\n" +
"**2️⃣ 🎮 Community opportunity**\n" +
"Game jams, game nights, hangouts, developer events, showcases or community collaborations that could benefit this server's community.\n\n" +
"Reply with `1` or `2`."
  );
}

async function handleOpportunityFlow(message, session) {
  const input = message.content.trim();

  if (input.toLowerCase() === "cancel") {
    clearDMSession(message.author.id);
    await message.reply("Your current flow has been cancelled.\n\n" + getMainMenu());
    return;
  }

  switch (session.step) {
    case "opportunity_type": {
      if (input !== "1" && input !== "2") {
        await message.reply("Please reply with `1` or `2`.");
        return;
      }

      session.type = input === "1" ? "business" : "community";
      session.step = "party";

      await message.reply(
"**1/4 — Who is behind this opportunity?**\n\n" +
"Enter the company, studio, Discord server, event organizer or individual involved."
      );
      return;
    }

    case "party": {
      session.party = input;
      session.step = "offer";

      await message.reply(
"**2/4 — Tell us about the opportunity.**\n\n" +
"Describe what you're proposing, offering or inviting ThrowTabs to be part of."
      );
      return;
    }

    case "offer": {
      session.offer = input;
      session.step = "expectation";

      await message.reply(
"**3/4 — What would our involvement look like?**\n\n" +
"Let us know what you'd like from ThrowTabs or its community, such as promotion, sponsorship, participation, collaboration or something else."
      );
      return;
    }

    case "expectation": {
      session.expectation = input;
      session.step = "proposal";

      await message.reply(
"**4/4 — Additional Context (Optional)**\n\n" +
"Is there anything else you'd like us to know about this opportunity?\n\n" +
"You can share a full announcement, event description, sponsorship proposal, promotional details, links or any other relevant information.\n\n" +
"Type `Skip` if you have nothing else to add."
      );
      return;
    }

    case "proposal": {
      session.proposal =
        input.toLowerCase() === "skip" ? "" : input;

      const evaluation = evaluateOpportunity(session);

      const adminChannel = await client.channels.fetch(
        ADMIN_CHANNEL_ID
      );

      if (!adminChannel || !adminChannel.isTextBased()) {
        await message.reply(
          "I couldn't submit your information because the review channel is unavailable. Please try again later."
        );
        clearDMSession(message.author.id);
        return;
      }

      await adminChannel.send({
        embeds: [buildOpportunityReport(session, evaluation)],
      });

      clearDMSession(message.author.id);

      await message.reply(
        "✅ Thanks! Your submission has been forwarded for internal review.\n\n" +
          "If the opportunity is a good fit, our team may contact you for further discussion.\n\n" +
          "Note that submission does not guarantee acceptance or a response."
      );

      return;
    }
  }
}

// =====================================================
// DM CHANNEL GUIDANCE FLOW
// =====================================================

async function handleChannelGuidance(message, session) {
  const input = message.content.trim();

  if (input.toLowerCase() === "cancel") {
    clearDMSession(message.author.id);
    await message.reply(
      "Your current flow has been cancelled.\n\n" + getMainMenu()
    );
    return;
  }

  const recommendation = getChannelRecommendation(input);

  if (!recommendation) {
    await message.reply("Please choose a number from `1` to `7`.");
    return;
  }

  clearDMSession(message.author.id);

  await message.reply(
    `**📍 Recommended channel: ${recommendation.channel}**\n\n` +
      `${recommendation.explanation}\n\n` +
      getPostingReminder()
  );
}

// =====================================================
// DM MESSAGE HANDLER
// =====================================================

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.guild) return;

  const userId = message.author.id;
  const input = message.content.trim();

  // Cancel works in either flow.
  if (input.toLowerCase() === "cancel") {
    clearDMSession(userId);
    await message.reply("Your current flow has been cancelled.\n\n" + getMainMenu());
    return;
  }

const session = dmSessions.get(userId);

if (session) {
  refreshSessionTimeout(userId, message.channel);
    if (session.flow === "channel") {
      await handleChannelGuidance(message, session);
      return;
    }

    if (session.flow === "opportunity") {
      await handleOpportunityFlow(message, session);
      return;
    }

    await handleOpportunityFlow(message, session);
    return;
  }

  // Main menu selection.
  if (input === "1") {
    dmSessions.set(userId, {
      flow: "channel",
      step: "channel_choice",
    });

    refreshSessionTimeout(userId, message.channel);

    await message.reply(getChannelMenu());
    return;
  }

  if (input === "2") {
    await startOpportunityFlow(message);

    const newSession = dmSessions.get(userId);
    newSession.flow = "opportunity";

    refreshSessionTimeout(userId, message.channel);

    return;
  }

  // Any other initial DM displays the menu.
  await message.reply(getMainMenu());
});

// =====================================================
// LOGIN
// =====================================================

if (!process.env.DISCORD_TOKEN) {
  console.error("Missing DISCORD_TOKEN in .env");
  process.exit(1);
}

client.login(process.env.DISCORD_TOKEN);