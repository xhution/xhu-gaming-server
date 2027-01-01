import { ChannelType, Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import { join } from 'node:path';
import { Auth } from './auth.js';
import { config } from './config.js';
import { HELP, aliases, names, slashCommands } from './commands.js';
import { LinkControl, attachScreen, createFollower } from './linux.js';
import { MediaControl } from './media-control.js';
import { createPanel } from './panel.js';
import { Radio } from './radio.js';
import { search } from './search.js';
import { Session } from './session.js';
import { Tunnel } from './tunnel.js';
import { card, logoFile, nowPlaying } from './ui.js';
import { createWeb, toCommand } from './web.js';
import { YtmLink } from './ytm-link.js';

const lime = text => `\x1b[38;2;191;251;4m${text}\x1b[0m`;
const stamp = () => new Date().toLocaleTimeString('sv-SE');
const log = { log: text => console.log(`${lime(stamp())} ${text}`), error: text => console.error(`${lime(stamp())} ! ${text}`) };

if (!config.token && !config.server) {
  log.error('DISCORD_TOKEN saknas i .env.');
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});
const link = new YtmLink();
const media = config.server ? new LinkControl(link) : new MediaControl();
const linux = config.server ? { createFollower } : {};
let loginError = '';
const sessions = new Map();
const panels = new Map(); // serverns senaste spelarmeddelande
const aloneTimers = new Map();

function sessionFor(guildId) {
  if (!sessions.has(guildId)) sessions.set(guildId, new Session(guildId, { media, log, ...linux }));
  return sessions.get(guildId);
}

function authorize(member, session) {
  if (config.allowedUsers.size && !config.allowedUsers.has(member.id)) throw new Error('Du har inte behörighet att styra boten.');
  const channel = member.voice?.channel;
  if (!channel) throw new Error('Gå in i en röstkanal först.');
  if (channel.type !== ChannelType.GuildVoice) throw new Error('Boten fungerar bara i vanliga röstkanaler.');
  if (session.channelId && session.mode !== 'idle' && session.channelId !== channel.id) throw new Error('Boten spelar i en annan röstkanal.');
  return channel;
}

async function updatePanel(guildId) {
  const message = panels.get(guildId);
  if (!message) return;
  await message.edit(nowPlaying(sessionFor(guildId).snapshot())).catch(() => {
    if (panels.get(guildId) === message) panels.delete(guildId);
  });
}

// reply() skickar svaret och ger tillbaka meddelandet.
async function run(name, { member, argument, reply }) {
  if (name === 'help') return reply(card(HELP));
  if (name === 'webb') {
    if (config.allowedUsers.size && !config.allowedUsers.has(member.id)) throw new Error('Du har inte behörighet till webbspelaren.');
    if (!web) throw new Error('Webbspelaren är avstängd. Kör Webbspelare.cmd på datorn.');
    if (!web.tunnel.url) throw new Error('Adressen är inte klar än. Försök igen om en stund.');
    return reply(card(`${web.tunnel.url}\nKoden står i kontrollpanelen på datorn.`));
  }
  const session = sessionFor(member.guild.id);
  const showPlayer = async () => {
    const old = panels.get(member.guild.id);
    panels.set(member.guild.id, await reply({ ...nowPlaying(session.snapshot()), files: [logoFile()] }));
    old?.delete().catch(() => {});
  };
  if (name === 'np') {
    await session.refresh();
    return showPlayer();
  }
  if (name === 'queue') {
    const { queue } = session.snapshot();
    return session.mode === 'queue' && queue.length ? showPlayer() : reply(card(session.mode === 'follow' ? 'Boten följer ytm-rs. Kön ser du i ytm-rs.' : 'Kön är tom.'));
  }

  const channel = authorize(member, session);
  switch (name) {
    case 'join':
      await session.join(channel);
      return reply(card('Jag är med i din röstkanal. Skriv `!follow` för att starta ljudet.'));
    case 'follow':
      await session.join(channel);
      await session.follow();
      await session.refresh();
      return showPlayer();
    case 'play': {
      if (!argument) throw new Error('Skriv `!play` följt av en länk eller söktext.');
      if (config.server) { // på servern spelar ytm-rs allt
        const song = /^https?:\/\//i.test(argument) ? null : (await search(argument))[0];
        const command = song ? { cmd: 'enqueue', value: song.id, next: true } : toCommand({ cmd: 'enqueue', value: argument });
        if (!link.ready) throw new Error('ytm-rs startar. Försök igen om en stund.');
        await session.join(channel);
        await session.follow();
        link.send(command);
        return reply(card(song ? `Spelas härnäst: **${song.title}** ${song.artist}` : 'Låten spelas härnäst.'));
      }
      await session.join(channel);
      const { track, position } = await session.enqueue(argument, member.id);
      return position === 0 ? showPlayer() : reply(card(`Lade till **${track.title.slice(0, 200)}** som nummer ${position} i kön.`));
    }
    case 'pause': await session.pause(); await reply(card('Pausad.')); break;
    case 'resume': await session.resume(); await reply(card('Spelar igen.')); break;
    case 'skip': await session.skip(); await reply(card('Nästa låt.')); break;
    case 'previous': await session.previous(); await reply(card('Föregående låt.')); break;
    case 'volume': await reply(card(`Volymen är ${session.setVolume(argument ? Number(argument) : NaN)} %.`)); break;
    case 'stop': session.stop(); await reply(card('Ljudet i Discord är stoppat. ytm-rs påverkas inte.')); break;
    case 'leave': session.leave(); await reply(card('Jag har lämnat röstkanalen.')); break;
  }
  await session.refresh();
  await updatePanel(member.guild.id);
}

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.inCachedGuild()) return;
  try {
    if (interaction.isButton() && interaction.customId.startsWith('xhu:')) {
      await interaction.deferUpdate();
      const session = sessionFor(interaction.guildId);
      try {
        authorize(interaction.member, session);
        const action = interaction.customId.slice(4);
        if (['previous', 'toggle', 'skip', 'stop'].includes(action)) await session[action]();
        if (['previous', 'skip'].includes(action) && session.mode === 'follow') await new Promise(r => setTimeout(r, 600));
        await session.refresh();
        await interaction.editReply(nowPlaying(session.snapshot()));
      } catch (error) {
        await interaction.followUp({ ...card(error.message, { error: true }), flags: MessageFlags.Ephemeral });
      }
      return;
    }
    if (!interaction.isChatInputCommand()) return;
    await interaction.deferReply();
    const argument = interaction.options.getString('query') ?? interaction.options.getInteger('procent')?.toString() ?? '';
    await run(interaction.commandName, {
      member: interaction.member, argument,
      // Hämtas som vanligt meddelande, så att spelaren kan uppdateras längre än 15 minuter.
      reply: async payload => { const sent = await interaction.editReply(payload); return interaction.channel?.messages.fetch(sent.id).catch(() => sent) ?? sent; },
    }).catch(error => interaction.editReply(card(error.message, { error: true })));
  } catch (error) { log.error(error.message); }
});

client.on(Events.MessageCreate, async message => {
  if (message.author.bot || !message.inGuild() || !message.content.startsWith('!')) return;
  const [, word, argument] = message.content.match(/^!(\S+)\s*([\s\S]*)$/) ?? [];
  if (!word) return;
  const typed = word.toLowerCase();
  try {
    if (typed === 'ping') return await message.reply(card('pong'));
    const name = Object.hasOwn(aliases, typed) ? aliases[typed] : typed;
    if (!names.has(name)) return;
    await run(name, { member: message.member, argument: argument.trim(), reply: payload => message.reply(payload) })
      .catch(error => message.reply(card(error.message, { error: true })));
  } catch (error) { log.error(error.message); }
});

client.on(Events.VoiceStateUpdate, (before, after) => {
  const guildId = after.guild.id;
  const session = sessions.get(guildId);
  if (!session) return;
  if (after.id === client.user.id && after.channelId && session.connection) session.channelId = after.channelId; // flyttad
  const channel = after.guild.channels.cache.get(session.channelId);
  const alone = channel && !channel.members.some(m => !m.user.bot);
  if (!alone) {
    clearTimeout(aloneTimers.get(guildId));
    aloneTimers.delete(guildId);
  } else if (config.aloneMinutes && !aloneTimers.has(guildId)) {
    aloneTimers.set(guildId, setTimeout(() => {
      aloneTimers.delete(guildId);
      session.leave();
      updatePanel(guildId);
      log.log('Lämnade röstkanalen, ingen var kvar.');
    }, config.aloneMinutes * 60_000));
  }
});

client.on(Events.Error, error => log.error(`Discord: ${error.message}`));
process.on('unhandledRejection', error => log.error(error?.message ?? String(error)));

// Uppdaterar spelaren när låten byts i ytm-rs eller kön går vidare.
const shown = new Map();
let polling = false;
const poll = setInterval(async () => {
  if (polling) return;
  polling = true;
  try {
    for (const [guildId, session] of sessions) {
      await session.refresh();
      const key = JSON.stringify(session.snapshot());
      if (shown.get(guildId) === key) continue;
      shown.set(guildId, key);
      await updatePanel(guildId);
    }
  } finally { polling = false; }
}, 2500);

const homeGuild = () => client.guilds.cache.get(config.guildId) ?? client.guilds.cache.first();
function home() {
  const guild = client.isReady() ? homeGuild() : null;
  if (!guild) throw new Error('Boten är inte inloggad på servern än.');
  return { guild, session: sessionFor(guild.id) };
}

function botState() {
  const guild = client.isReady() ? homeGuild() : null;
  if (!guild) return { ready: false, error: loginError };
  return {
    ready: true, bot: client.user.username, guild: guild.name,
    channels: guild.channels.cache.filter(c => c.type === ChannelType.GuildVoice).sort((a, b) => a.rawPosition - b.rawPosition)
      .map(c => ({ id: c.id, name: c.name, people: c.members.filter(m => !m.user.bot).size })),
    ...sessionFor(guild.id).snapshot(),
  };
}

const control = name => async () => {
  const { session } = home();
  await session[name]();
  await session.refresh();
};

// Det som får göras både från kontrollpanelen och från webbspelaren.
const botActions = {
  follow: async ({ channelId }) => {
    const { guild, session } = home();
    const channel = guild.channels.cache.get(String(channelId));
    if (channel?.type !== ChannelType.GuildVoice) throw new Error('Välj en röstkanal.');
    await session.join(channel);
    await session.follow();
    await session.refresh();
  },
  stop: control('stop'),
  leave: control('leave'),
  volume: async ({ percent }) => { home().session.setVolume(Number(percent)); },
};

// Webbspelaren: egen server på egen port, så att tunneln aldrig når kontrollpanelen.
let web = null;
async function startWeb() {
  const auth = new Auth({ file: join(config.dataDir, 'web.json'), code: config.webCode });
  const radio = new Radio({ log, ...linux });
  const tunnel = new Tunnel({ port: config.webPort, token: config.tunnelToken, publicUrl: config.publicUrl, log });
  const server = await createWeb({
    port: config.webPort, auth, radio, link, media, bot: { state: botState, actions: botActions }, screen: Boolean(config.screenSocket),
    ...(config.server ? { address: '0.0.0.0', hosts: () => null } : { hosts: () => tunnel.url ? [new URL(tunnel.url).host] : [] }),
  });
  if (config.screenSocket) attachScreen(server, { auth, socketPath: config.screenSocket });
  link.connect();
  if (config.server) {
    log.log(`Webbspelaren är igång på port ${config.webPort}.`);
    log.log(auth.data.own ? 'Logga in med koden från appens inställningar.' : `Kod till webbspelaren: ${auth.code}`);
    if (config.webCode && !auth.data.own) log.error('Den egna koden är för kort (minst 12 bokstäver och siffror), så en egen har skapats.');
  } else tunnel.start();
  web = { auth, radio, link, tunnel };
}
const webState = () => web ? { url: web.tunnel.url, error: web.tunnel.error, code: web.auth.code, listeners: web.radio.listeners, queue: web.link.ready } : null;

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  clearInterval(poll);
  for (const session of sessions.values()) session.leave();
  web?.tunnel.stop();
  web?.radio.stop();
  web?.link.close();
  media.close();
  client.destroy().finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);


if (!config.server) try {
  await createPanel({
    port: config.panelPort,
    getState: () => ({ ...botState(), web: webState() }),
    actions: {
      ...botActions,
      toggle: control('toggle'), skip: control('skip'), previous: control('previous'),
      newcode: async () => {
        if (!web) throw new Error('Webbspelaren är avstängd.');
        web.auth.renew();
        web.radio.stop(); // kopplar bort den som lyssnar med den gamla koden
      },
      shutdown: async () => { setTimeout(shutdown, 200); },
    },
  });
} catch (error) {
  log.error(error.code === 'EADDRINUSE' ? `Port ${config.panelPort} är upptagen. Boten är troligen redan igång.` : error.message);
  process.exit(1);
}

if (config.web) {
  try { await startWeb(); } catch (error) { log.error(`Webbspelaren startade inte: ${error.message}`); }
}

client.once(Events.ClientReady, ready => {
  log.log(`${lime('XHU MUSIC')} inloggad som ${ready.user.tag}`);
  if (!config.server) log.log(`Kontrollpanel: http://127.0.0.1:${config.panelPort}`);
  else for (const guild of ready.guilds.cache.values()) guild.commands.set(slashCommands).catch(error => log.error(`Kommandona i ${guild.name}: ${error.message}`));
});
async function login() {
  if (!config.token) {
    loginError = 'Fyll i Discord-token under Inställningar för appen.';
    return log.error(loginError);
  }
  try {
    await client.login(config.token);
    loginError = '';
  } catch (error) {
    const fixed = error.code === 'TokenInvalid' ? 'Discord-token stämmer inte. Skapa en ny i Discord Developer Portal.'
      : /disallowed intents/i.test(error.message) ? 'Slå på Message Content Intent under Bot i Discord Developer Portal.' : '';
    loginError = fixed || `Kunde inte logga in på Discord: ${error.message}`;
    log.error(loginError);
    if (!config.server) process.exit(1);
    if (!fixed) setTimeout(login, 30_000); // nätet kan vara nere just vid uppstart
  }
}
login();
