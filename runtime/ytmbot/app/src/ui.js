import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown } from 'discord.js';
import { join } from 'node:path';
import { ROOT } from './config.js';

export const LIME = 0xbffb04;
const LOGO = join(ROOT, 'public', 'logo.png');

const cut = (text, max) => text.length > max ? `${text.slice(0, max - 1)}…` : text;
const safe = (text, max = 200) => escapeMarkdown(cut(text, max));

export function card(text, { error = false } = {}) {
  return { embeds: [new EmbedBuilder().setColor(error ? 0xffffff : LIME).setDescription(cut(text, 4000))], allowedMentions: { parse: [] } };
}

export function nowPlaying(s) {
  const embed = new EmbedBuilder().setColor(LIME).setAuthor({ name: 'XHU MUSIC' }).setThumbnail('attachment://xhu-logo.png');
  if (s.mode === 'idle') {
    embed.setTitle('Inget spelas').setDescription('Skriv `!follow` för att höra ytm-rs här.');
  } else {
    const waiting = s.mode === 'follow' && !s.pid;
    embed.setTitle(waiting ? 'Väntar på ytm-rs' : safe(s.title ?? 'ytm-rs'));
    embed.setDescription(waiting ? 'Starta ytm-rs så kopplas ljudet på av sig självt.' : safe(s.artist ?? 'Ljud från datorn'));
    embed.addFields(
      { name: 'Läge', value: s.mode === 'follow' ? 'Följer ytm-rs' : 'YouTube-kö', inline: true },
      { name: 'Status', value: waiting ? 'Väntar' : s.paused ? 'Pausad' : 'Spelar', inline: true },
      { name: 'Volym', value: `${s.volume} %`, inline: true },
    );
    if (s.queue.length) {
      const rows = s.queue.slice(0, 5).map((t, i) => `${i + 1}. ${safe(t.title, 80)} (${t.duration})`);
      if (s.queue.length > 5) rows.push(`… och ${s.queue.length - 5} till`);
      embed.addFields({ name: 'Näst på tur', value: rows.join('\n') });
    }
  }
  const off = s.mode === 'idle';
  const button = (id, label, style, disabled) => new ButtonBuilder().setCustomId(`xhu:${id}`).setLabel(label).setStyle(style).setDisabled(disabled);
  const row = new ActionRowBuilder().addComponents(
    button('previous', '⏮', ButtonStyle.Secondary, s.mode !== 'follow'),
    button('toggle', s.paused ? '▶ Spela' : '⏸ Pausa', ButtonStyle.Success, off),
    button('skip', '⏭', ButtonStyle.Secondary, off),
    button('stop', '⏹ Stoppa', ButtonStyle.Secondary, off),
  );
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

export const logoFile = () => new AttachmentBuilder(LOGO, { name: 'xhu-logo.png' });
