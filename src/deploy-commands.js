require('dotenv').config();
const { REST, Routes, SlashCommandBuilder, ChannelType, PermissionFlagsBits } = require('discord.js');
const { CATEGORIES } = require('./categories');

const categoryChoices = CATEGORIES.map(c => ({ name: c.label, value: c.key }));
const commands = [
  new SlashCommandBuilder().setName('createpanel').setDescription('Post the GTA V DMO support ticket panel.'),
  new SlashCommandBuilder().setName('newticket').setDescription('Open a private support ticket.')
    .addStringOption(o => o.setName('category').setDescription('Choose the support category.').setRequired(true).addChoices(...categoryChoices)),
  new SlashCommandBuilder().setName('claim').setDescription('Claim the ticket you are viewing.'),
  new SlashCommandBuilder().setName('assign').setDescription('Assign this ticket to a staff member.')
    .addUserOption(o => o.setName('member').setDescription('Staff member to assign.').setRequired(true)),
  new SlashCommandBuilder().setName('close').setDescription('Close this support ticket.'),
  new SlashCommandBuilder().setName('reopen').setDescription('Reopen this closed ticket.'),
  new SlashCommandBuilder().setName('add').setDescription('Give a member access to this ticket.')
    .addUserOption(o => o.setName('member').setDescription('Member to add.').setRequired(true)),
  new SlashCommandBuilder().setName('remove').setDescription('Remove a member from this ticket.')
    .addUserOption(o => o.setName('member').setDescription('Member to remove.').setRequired(true)),
  new SlashCommandBuilder().setName('transcript').setDescription('Generate and save a transcript for this ticket.'),
  new SlashCommandBuilder().setName('ticketstats').setDescription('Show support ticket statistics.'),
  new SlashCommandBuilder().setName('setstaff').setDescription('Set the staff role allowed to manage tickets.')
    .addRoleOption(o => o.setName('role').setDescription('Staff role.').setRequired(true)),
  new SlashCommandBuilder().setName('setcategory').setDescription('Set the Discord category parent for a ticket type.')
    .addStringOption(o => o.setName('ticket_type').setDescription('Ticket type.').setRequired(true).addChoices(...categoryChoices))
    .addChannelOption(o => o.setName('channel_category').setDescription('Discord category channel.').setRequired(true).addChannelTypes(ChannelType.GuildCategory)),
  new SlashCommandBuilder().setName('setlogs').setDescription('Set the channel where ticket transcripts are logged.')
    .addChannelOption(o => o.setName('channel').setDescription('Text channel for logs.').setRequired(true).addChannelTypes(ChannelType.GuildText)),
  new SlashCommandBuilder().setName('setwelcome').setDescription('Set the channel for automatic welcome messages.')
    .addChannelOption(o => o.setName('channel').setDescription('Welcome channel.').setRequired(true).addChannelTypes(ChannelType.GuildText)),
  new SlashCommandBuilder().setName('blacklist').setDescription('Block a member from opening tickets.')
    .addUserOption(o => o.setName('member').setDescription('Member to block.').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('Reason for the block.').setMaxLength(500)),
  new SlashCommandBuilder().setName('unblacklist').setDescription('Restore a member’s ticket access.')
    .addUserOption(o => o.setName('member').setDescription('Member to unblock.').setRequired(true)),
  new SlashCommandBuilder().setName('priority').setDescription('Set this ticket priority.')
    .addStringOption(o => o.setName('level').setDescription('Priority level.').setRequired(true)
      .addChoices({ name: 'Low', value: 'low' }, { name: 'Normal', value: 'normal' }, { name: 'High', value: 'high' }, { name: 'Urgent', value: 'urgent' })),
  new SlashCommandBuilder().setName('staffactivity').setDescription('View recent staff ticket activity.'),
  new SlashCommandBuilder().setName('setuproles').setDescription('Create any missing standard GTA DMO roles.')
];

async function main() {
  if (!process.env.DISCORD_TOKEN || !process.env.DISCORD_CLIENT_ID) throw new Error('DISCORD_TOKEN and DISCORD_CLIENT_ID are required');
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  const route = process.env.DISCORD_GUILD_ID
    ? Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID, process.env.DISCORD_GUILD_ID)
    : Routes.applicationCommands(process.env.DISCORD_CLIENT_ID);
  await rest.put(route, { body: commands.map(c => c.toJSON()) });
  console.log(`Registered ${commands.length} slash commands.`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
