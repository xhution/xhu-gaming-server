import { SlashCommandBuilder } from 'discord.js';

const make = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description);

export const slashCommands = [
  make('follow', 'Skicka ljudet från ytm-rs till din röstkanal'),
  make('np', 'Visa spelaren med knappar'),
  make('pause', 'Pausa musiken'),
  make('resume', 'Fortsätt spela'),
  make('skip', 'Nästa låt'),
  make('previous', 'Föregående låt (ytm-rs)'),
  make('volume', 'Ändra botens volym').addIntegerOption(o => o.setName('procent').setDescription('0 till 150').setMinValue(0).setMaxValue(150).setRequired(true)),
  make('play', 'Lägg en YouTube-låt i kön').addStringOption(o => o.setName('query').setDescription('Länk eller söktext').setRequired(true)),
  make('queue', 'Visa kön'),
  make('stop', 'Stoppa ljudet i Discord'),
  make('join', 'Gå med i din röstkanal'),
  make('leave', 'Lämna röstkanalen'),
  make('webb', 'Visa adressen till webbspelaren'),
  make('help', 'Visa alla kommandon'),
].map(c => c.toJSON());

export const aliases = { web: 'webb', ytm: 'follow', next: 'skip', n: 'skip', prev: 'previous', vol: 'volume', p: 'play', q: 'queue', hjälp: 'help' };
export const names = new Set(slashCommands.map(c => c.name));

export const HELP = [
  '**Följ ytm-rs**', '`!follow` starta ljudet · `!np` spelare med knappar',
  '', '**Styr**', '`!pause` `!resume` `!skip` `!previous` `!volume 80` `!stop`',
  '', '**YouTube-kö**', '`!play <länk eller sökning>` `!queue`',
  '', '**Röstkanal**', '`!join` `!leave`', '', '**Lyssna i webbläsaren**', '`!webb` visar adressen', '', 'Alla finns också med `/`.',
].join('\n');
