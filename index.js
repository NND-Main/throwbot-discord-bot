// index.js
require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
} = require("discord.js");

const cron = require("node-cron");

// NEW: import the QOTD rotation module
const { getNextQuestion, wasPostedToday } = require("./qotd");

// =====================================================
// CONFIGURATION
// =====================================================

const SHOWCASE_CHANNEL_ID = "1530298600142405632";
const FEATURED_CHANNEL_ID = "1577515044256751767";
const ADMIN_CHANNEL_ID = "1577532682726932490";

// NEW: QOTD channel
const QOTD_CHANNEL_ID = "1581378394875240448";

// NEW: Intro channel
const INTRO_CHANNEL_ID = "1582067623305154630";

const INTRO_REACTIONS = ["👋", "🌸", "🌿", "🦋", "✨", "💙"];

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

const dmSessions = new Map();
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

function refreshSessionTimeout(userId, channel) { /* unchanged */ }
function clearDMSession(userId) { /* unchanged */ }

let monthlyReportRunning = false;

// =====================================================
// NEW: QOTD POSTER
// =====================================================

async function postQOTD() {
  try {
    const channel = await client.channels.fetch(QOTD_CHANNEL_ID);

    if (!channel || !channel.isTextBased()) {
      console.error("QOTD channel not found or not text-based.");
      return;
    }

    const { question, positionInCycle } = getNextQuestion();

    await channel.send({
      content:
        `**🎮 Question of the Day**\n\n` +
        `**${question}**\n\n` +
        `-# ${positionInCycle}/250`,
    });

    console.log(`Posted QOTD (${positionInCycle}/250)`);
  } catch (error) {
    console.error("Failed to post QOTD:", error);
  }
}

// =====================================================
// BOT STATUS
// =====================================================

client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag}`);

  client.user.setActivity("Helping the community");

  // ---- Monthly featured catch-up ----
  // runMonthlyReport() already checks wasMonthAlreadyReported(), so this is
  // safe to call on every startup. It will no-op if the current month is done.
  await runMonthlyReport();

  cron.schedule(
    "0 9 1 * *",
    async () => {
      await runMonthlyReport();
    },
    { timezone: TIME_ZONE }
  );

  // ---- QOTD catch-up + daily schedule ----
  // Catch-up: post once if today hasn't been posted yet.
  // This handles "bot was offline at 10:00" cleanly.
  if (!wasPostedToday(TIME_ZONE)) {
    await postQOTD();
  }

  cron.schedule(
    "0 10 * * *",
    async () => {
      // GUARD: skip if the catch-up (or a previous run) already posted today.
      if (wasPostedToday(TIME_ZONE)) {
        console.log("QOTD already posted today — skipping cron run.");
        return;
      }
      await postQOTD();
    },
    { timezone: TIME_ZONE }
  );

  console.log("Monthly featured-project scheduler started.");
  console.log("QOTD scheduler started (daily 10:00 IST).");
});

// =====================================================
// INDIE SHOWCASE: REACTIONS + THREADS
// =====================================================

client.on("messageCreate", async (message) => {
  if (!message.guild) return;
  if (message.author.bot) return;
  if (message.channelId !== SHOWCASE_CHANNEL_ID) return;

  try {
    // Add the three feedback reactions.
    for (const emoji of ["⭐", "🤷", "👎"]) {
      await message.react(emoji);
    }

    // Create a thread attached to the submitted creation.
const displayName =
  message.author.displayName || message.author.username;

const thread = await message.startThread({
  name: `${displayName}'s Thread`.slice(0, 100),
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
// INTRO CHANNEL: RANDOM REACTION + DIVIDER GIF
// =====================================================

const INTRO_DIVIDER_URL =
  "https://img.glittergfx.com/dividers/misc/22ro-sweet-blue-bow-divider.gif";

client.on("messageCreate", async (message) => {
  if (!message.guild) return;
  if (message.author.bot) return;
  if (message.channelId !== INTRO_CHANNEL_ID) return;

  try {
    // 1) Random reaction on the user's message.
    const emoji =
      INTRO_REACTIONS[Math.floor(Math.random() * INTRO_REACTIONS.length)];
    await message.react(emoji);

    // 2) Post the divider GIF after the message.
    await message.channel.send({
      files: [
        {
          attachment: INTRO_DIVIDER_URL,
          name: "divider.gif",
        },
      ],
    });
  } catch (error) {
    console.error("Intro reaction/divider error:", error);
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

// Returns the IDs of humans, other than the author, who reacted with ⭐.
// Errors are not caught here: the selection is relative to the whole month,
// so a partial count would distort it. runMonthlyReport() logs the error and
// publishes nothing, leaving the month to be retried.
async function fetchUniqueStarUsers(message) {
  const starReaction = message.reactions.cache.find(
    (reaction) => reaction.emoji.name === "⭐"
  );

  if (!starReaction) return [];

  const userIds = new Set();
  let after;

  while (true) {
    const users = await starReaction.users.fetch({
      limit: 100,
      ...(after ? { after } : {}),
    });

    for (const user of users.values()) {
      if (!user.bot && user.id !== message.author.id) userIds.add(user.id);
    }

    if (users.size < 100) break;
    after = users.lastKey();
  }

  return [...userIds];
}

// A post is selected when its stars are:
//   1. above the month's median, counting zero-star posts, so the shortlist
//      can never exceed half of the submissions, and
//   2. at least the average of posts that got any star, so it is among the
//      stronger of the appreciated ones.
function selectStandoutPosts(posts) {
  if (posts.length === 0) return [];

  const counts = posts.map((post) => post.starCount).sort((a, b) => a - b);
  const middle = Math.floor(counts.length / 2);
  const median =
    counts.length % 2 ? counts[middle] : (counts[middle - 1] + counts[middle]) / 2;

  const total = counts.reduce((sum, count) => sum + count, 0);
  const starred = counts.filter((count) => count > 0).length;

  // Multiplication instead of division avoids rounding problems.
  return posts.filter(
    ({ starCount }) => starCount > median && starCount * starred >= total
  );
}

async function getQualifiedPosts(sourceChannel, start, end) {
  const eligible = [];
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
      if (message.author.bot || message.system) continue;

      const uniqueStarUsers = await fetchUniqueStarUsers(message);

      // Keep zero-star posts too: they are part of the month's baseline.
      eligible.push({ message, starCount: uniqueStarUsers.length });
    }

    const oldestMessage = messages.reduce((oldest, current) =>
      current.createdTimestamp < oldest.createdTimestamp ? current : oldest
    );

    // Messages are returned newest first. Once we reach
    // the beginning of the reporting month, stop fetching.
    if (oldestMessage.createdAt < start) break;

    before = oldestMessage.id;
  }

  const selected = selectStandoutPosts(eligible);

  console.log(
    `Featured selection: ${selected.length} of ${eligible.length} eligible post(s).`
  );

  return selected;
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
    const sourceChannel = await client.channels.fetch(SHOWCASE_CHANNEL_ID);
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
// OPPORTUNITY EVALUATION: STRUCTURED QUESTIONNAIRE
// =====================================================

// Each option has a stable key (used by the assessment logic)
// and a label (shown to the submitter and in the admin report).
const OPPORTUNITY_OPTIONS = {
  business: {
    type: [
      { key: "sponsorship", label: "Sponsorship" },
      { key: "advertising", label: "Advertising" },
      { key: "paid_promotion", label: "Paid promotion" },
      { key: "commercial_partnership", label: "Commercial partnership" },
      { key: "affiliate_partnership", label: "Affiliate partnership" },
      { key: "other", label: "Other" },
    ],
    offer: [
      { key: "payment", label: "Payment / sponsorship budget" },
      { key: "ad_placement", label: "Advertising placement" },
      { key: "revenue_share", label: "Revenue sharing" },
      { key: "product_service", label: "Product / service" },
      { key: "exposure", label: "Exposure / promotion" },
      { key: "other", label: "Other" },
    ],
    expectation: [
      { key: "promotion", label: "Advertisement / promotion" },
      { key: "sponsorship", label: "Sponsorship" },
      { key: "partnership", label: "Partnership" },
      { key: "affiliate_promotion", label: "Affiliate promotion" },
      { key: "other", label: "Other" },
    ],
  },
  community: {
    type: [
      { key: "game_jam", label: "Game jam / hackathon" },
      { key: "game_night", label: "Game night / hangout" },
      { key: "developer_event", label: "Developer event" },
      { key: "community_showcase", label: "Community showcase" },
      { key: "cross_server", label: "Cross-server collaboration" },
      { key: "other_activity", label: "Other community activity" },
    ],
    offer: [
      { key: "invitations", label: "Event invitations / participation" },
      { key: "access", label: "Access to activities" },
      { key: "joint_events", label: "Joint events" },
      { key: "exposure", label: "Community exposure" },
      { key: "shared_activities", label: "Shared activities / collaboration" },
      { key: "other", label: "Other" },
    ],
    expectation: [
      { key: "member_participation", label: "Member participation" },
      { key: "server_promotion", label: "Server promotion" },
      { key: "joint_promotion", label: "Joint promotion" },
      { key: "hosting", label: "Hosting / organizing" },
      { key: "collaboration", label: "Collaboration" },
      { key: "other", label: "Other" },
    ],
  },
};

const OPPORTUNITY_QUESTIONS = {
  business: {
    type: "What type of opportunity is this?",
    offer: "What are you offering ThrowTabs?",
    expectation: "What do you expect from ThrowTabs?",
  },
  community: {
    type: "What type of opportunity is this?",
    offer: "What are you offering our community?",
    expectation: "What do you expect from ThrowTabs or its community?",
  },
};

// Steps that use numbered menus, mapped to their question number.
const OPPORTUNITY_MENU_STEPS = {
  opp_type: { field: "type", number: 2, next: "offer" },
  offer: { field: "offer", number: 3, next: "expectation" },
  expectation: { field: "expectation", number: 4, next: "proposal" },
};

const NUMBER_EMOJIS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣"];

function buildSelectionPrompt(session, step) {
  const config = OPPORTUNITY_MENU_STEPS[step];
  const options = OPPORTUNITY_OPTIONS[session.type][config.field];
  const question = OPPORTUNITY_QUESTIONS[session.type][config.field];

  const lines = options
    .map((option, index) => `**${NUMBER_EMOJIS[index]}** ${option.label}`)
    .join("\n");

  return (
    `**${config.number}/5 — ${question}**\n\n` +
    `${lines}\n\n` +
    "Select one or more options by replying with comma-separated numbers, " +
    "for example `1,3`."
  );
}

// Returns { keys } on success or { error } on invalid input.
function parseSelections(input, options) {
  const tokens = input.split(",").map((token) => token.trim());

  if (tokens.length === 0 || tokens.some((token) => token === "")) {
    return {
      error:
        "Please reply with numbers separated by commas, for example `1,3`.",
    };
  }

  const indexes = [];

  for (const token of tokens) {
    if (!/^\d+$/.test(token)) {
      return {
        error:
          `\`${truncateText(token, 30)}\` isn't a valid option. ` +
          `Please use numbers from \`1\` to \`${options.length}\`, separated by commas.`,
      };
    }

    const number = Number(token);

    if (number < 1 || number > options.length) {
      return {
        error:
          `Option \`${number}\` doesn't exist. ` +
          `Please choose numbers from \`1\` to \`${options.length}\`.`,
      };
    }

    if (indexes.includes(number - 1)) {
      return {
        error:
          `Option \`${number}\` was selected more than once. ` +
          "Please select each option only once.",
      };
    }

    indexes.push(number - 1);
  }

  return { keys: indexes.map((index) => options[index].key) };
}

function getSelectionLabels(category, field, keys) {
  const options = OPPORTUNITY_OPTIONS[category][field];

  return (keys || [])
    .map((key) => options.find((option) => option.key === key)?.label)
    .filter(Boolean);
}

// =====================================================
// OPPORTUNITY EVALUATION: ASSESSMENT LOGIC
// =====================================================

// Business: value of what is offered to ThrowTabs.
const BUSINESS_OFFER_VALUE = {
  payment: 3,
  revenue_share: 2,
  ad_placement: 1,
  product_service: 1,
  exposure: 0,
  other: 0,
};

// Business: effort / commitment expected from ThrowTabs.
const BUSINESS_EXPECTATION_COST = {
  promotion: 1,
  sponsorship: 2,
  partnership: 1,
  affiliate_promotion: 2,
  other: 1,
};

// Community: how relevant the activity is to the server's
// game-development community.
const COMMUNITY_TYPE_VALUE = {
  game_jam: 2,
  developer_event: 2,
  community_showcase: 1,
  cross_server: 1,
  game_night: 0,
  other_activity: 0,
};

// Community: value of what is offered to our community.
const COMMUNITY_OFFER_VALUE = {
  joint_events: 2,
  shared_activities: 2,
  invitations: 1,
  access: 1,
  exposure: 1,
  other: 0,
};

// Community: effort / participation expected from ThrowTabs
// or its members.
const COMMUNITY_EXPECTATION_COST = {
  hosting: 3,
  server_promotion: 2,
  member_participation: 1,
  joint_promotion: 1,
  collaboration: 1,
  other: 1,
};

function sumWeights(keys, weights) {
  return keys.reduce((total, key) => total + (weights[key] || 0), 0);
}

function evaluateBusinessOpportunity(data) {
  const offers = data.offers;
  const expectations = data.expectations;
  const reasons = [];

  const hasPayment = offers.includes("payment");
  const hasRevenueShare = offers.includes("revenue_share");
  const hasMonetaryValue = hasPayment || hasRevenueShare;
  const onlyWeakOffers = offers.every(
    (key) => key === "exposure" || key === "other"
  );

  const asksForWork = expectations.some((key) =>
    ["promotion", "sponsorship", "affiliate_promotion"].includes(key)
  );

  // Cap the benefit so selecting every offer cannot inflate the score.
  const benefit = Math.min(sumWeights(offers, BUSINESS_OFFER_VALUE), 5);
  const cost = sumWeights(expectations, BUSINESS_EXPECTATION_COST);
  const score = benefit - cost;

  // Promotion, sponsorship or affiliate work for exposure only.
  if (asksForWork && onlyWeakOffers) {
    reasons.push(
      "Asks ThrowTabs for promotion/sponsorship while offering only exposure or unspecified value."
    );
    return { classification: "REJECT", score, reasons };
  }

  if (hasMonetaryValue && score >= 2) {
    reasons.push(
      "Offers payment or revenue sharing that outweighs the commitment requested."
    );
    return { classification: "RECOMMENDED FOR REVIEW", score, reasons };
  }

  if (!hasMonetaryValue) {
    reasons.push("No payment or revenue sharing offered.");
  }

  if (score < 2) {
    reasons.push("Commitment requested is high relative to the value offered.");
  }

  return { classification: "LOW PRIORITY", score, reasons };
}

function evaluateCommunityOpportunity(data) {
  const types = data.types;
  const offers = data.offers;
  const expectations = data.expectations;
  const reasons = [];

  const relevantType = types.some((key) =>
    ["game_jam", "developer_event", "community_showcase", "cross_server"].includes(key)
  );

  const hasSubstantiveOffer = offers.some((key) =>
    ["invitations", "access", "joint_events", "shared_activities"].includes(key)
  );

  const heavyAsk = expectations.some((key) =>
    ["server_promotion", "hosting"].includes(key)
  );

  // Use the strongest selected activity type, and cap offer value,
  // so selecting many options cannot inflate the score.
  const typeValue = Math.max(
    ...types.map((key) => COMMUNITY_TYPE_VALUE[key] || 0)
  );
  const offerValue = Math.min(sumWeights(offers, COMMUNITY_OFFER_VALUE), 4);
  const benefit = typeValue + offerValue;
  const cost = sumWeights(expectations, COMMUNITY_EXPECTATION_COST);
  const score = benefit - cost;

  // Wants promotion or hosting but offers nothing concrete.
  if (heavyAsk && !hasSubstantiveOffer) {
    reasons.push(
      "Requests server promotion or hosting without offering concrete activities or participation."
    );
    return { classification: "REJECT", score, reasons };
  }

  if (relevantType && hasSubstantiveOffer && score >= 2 && cost <= 3) {
    reasons.push(
      "Relevant activity with concrete benefit to the community and a manageable commitment."
    );
    return { classification: "RECOMMENDED FOR REVIEW", score, reasons };
  }

  if (!relevantType) {
    reasons.push("Activity type has limited relevance to the community's focus.");
  }

  if (!hasSubstantiveOffer) {
    reasons.push("No concrete activities or participation offered to the community.");
  }

  if (cost > 3) {
    reasons.push("Participation or effort requested from ThrowTabs is high.");
  } else if (score < 2) {
    reasons.push("Benefit to the community is low relative to what is requested.");
  }

  return { classification: "LOW PRIORITY", score, reasons };
}

function evaluateOpportunity(data) {
  // Only RECOMMENDED FOR REVIEW, LOW PRIORITY and REJECT are used.
  // Insufficient or ambiguous selections fall back to LOW PRIORITY.
  if (
    !data.types?.length ||
    !data.offers?.length ||
    !data.expectations?.length
  ) {
    return {
      classification: "LOW PRIORITY",
      score: 0,
      reasons: ["Selections were incomplete."],
    };
  }

  return data.type === "business"
    ? evaluateBusinessOpportunity(data)
    : evaluateCommunityOpportunity(data);
}

function buildOpportunityReport(data, evaluation) {
  const typeLabel =
    data.type === "business"
      ? "A — Business Opportunity"
      : "B — Community Opportunity";

  const typeLabels = getSelectionLabels(data.type, "type", data.types);
  const offerLabels = getSelectionLabels(data.type, "offer", data.offers);
  const expectationLabels = getSelectionLabels(
    data.type,
    "expectation",
    data.expectations
  );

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
        name: "Organizer / party",
        value: truncateText(data.party || "Not provided", 1000),
        inline: false,
      },
      {
        name: "Opportunity type",
        value: truncateText(typeLabels.join(", ") || "Not provided", 1000),
        inline: false,
      },
      {
        name: data.type === "business" ? "Offering ThrowTabs" : "Offering our community",
        value: truncateText(offerLabels.join(", ") || "Not provided", 1000),
        inline: false,
      },
      {
        name:
          data.type === "business"
            ? "Expects from ThrowTabs"
            : "Expects from ThrowTabs / community",
        value: truncateText(expectationLabels.join(", ") || "Not provided", 1000),
        inline: false,
      },
      {
        name: "Additional context",
        value: truncateText(data.proposal || "Not provided", 1000),
        inline: false,
      },
      {
        name: "Assessment result",
        value: truncateText(
          `**${evaluation.classification}** (score: ${evaluation.score})\n` +
            evaluation.reasons.map((reason) => `• ${reason}`).join("\n"),
          1000
        ),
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
"**1/5 — Who is behind this opportunity?**\n\n" +
"Enter the company, studio, Discord server, event organizer or individual involved."
      );
      return;
    }

    case "party": {
      session.party = input;
      session.step = "opp_type";

      await message.reply(buildSelectionPrompt(session, "opp_type"));
      return;
    }

    case "opp_type":
    case "offer":
    case "expectation": {
      const config = OPPORTUNITY_MENU_STEPS[session.step];
      const options = OPPORTUNITY_OPTIONS[session.type][config.field];

      const result = parseSelections(input, options);

      if (result.error) {
        await message.reply(result.error);
        return;
      }

      if (config.field === "type") session.types = result.keys;
      if (config.field === "offer") session.offers = result.keys;
      if (config.field === "expectation") session.expectations = result.keys;

      session.step = config.next;

      if (config.next === "proposal") {
        await message.reply(
"**5/5 — Additional Context (Optional)**\n\n" +
"Is there anything else you'd like us to know about this opportunity?\n\n" +
"You can share a full announcement, event description, sponsorship proposal, promotional details, links or any other relevant information.\n\n" +
"Type `Skip` if you have nothing else to add."
        );
        return;
      }

      await message.reply(buildSelectionPrompt(session, config.next));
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