import { REST, Routes } from 'discord.js';
import { config } from './config.js';
import { slashCommands } from './commands.js';

if (!config.token || !config.clientId || !config.guildId) {
  console.error('DISCORD_TOKEN, DISCORD_CLIENT_ID och DISCORD_GUILD_ID måste finnas i .env.');
  process.exit(1);
}
try {
  await new REST({ version: '10' }).setToken(config.token)
    .put(Routes.applicationGuildCommands(config.clientId, config.guildId), { body: slashCommands });
  console.log(`Registrerade ${slashCommands.length} kommandon.`);
} catch (error) {
  console.error(`Kunde inte registrera kommandona: ${error.message}`);
  process.exitCode = 1;
}
