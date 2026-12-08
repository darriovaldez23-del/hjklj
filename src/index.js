require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const {
  Client, GatewayIntentBits, Partials, ChannelType, PermissionFlagsBits,
  EmbedBuilder, AttachmentBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
  ActionRowBuilder, MessageFlags
} = require('discord.js');
const { pool, initialize, setting, setSetting } = require('./db');
const { CATEGORIES, STAFF_ROLE_NAMES, getCategory, panelPayload, ticketControls } = require('./categories');
const { isStaff, canManage } = require('./permissions');

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent], partials: [Partials.Channel] });
const ephemeral = MessageFlags.Ephemeral;

async function reply(interaction, content, options = {}) {
  const payload = { content, ...options };
  if (interaction.deferred || interaction.replied) return interaction.followUp({ ...payload, flags: ephemeral });
  return interaction.reply({ ...payload, flags: ephemeral });
}
async function recordActivity(guildId, ticketId, staffId, action, details = {}) {
  await pool.query('INSERT INTO staff_activity (guild_id,ticket_id,staff_id,action,details) VALUES ($1,$2,$3,$4,$5)', [guildId, ticketId, staffId, action, details]);
}
async function getTicket(channelId) {
  const { rows } = await pool.query('SELECT * FROM tickets WHERE channel_id=$1', [channelId]);
  return rows[0] || null;
}
async function requireTicket(interaction) {
  const ticket = await getTicket(interaction.channelId);
  if (!ticket) { await reply(interaction, 'This command can only be used inside a ticket channel.'); return null; }
  return ticket;
}
async function requireStaff(interaction) {
  if (!(await isStaff(interaction.member))) { await reply(interaction, 'You need the configured staff role or server management permission to do that.'); return false; }
  return true;
}
async function logToChannel(guild, embed, files = []) {
  const id = await setting(guild.id, 'logs_channel_id');
  if (!id) return;
  const channel = await guild.channels.fetch(id).catch(() => null);
  if (channel?.isTextBased()) await channel.send({ embeds: [embed], files }).catch(err => console.error('Could not send ticket log:', err.message));
}
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}
function transcriptDocument(ticket, messages) {
  const entries = messages.map(m => `<article><header>${escapeHtml(m.author_tag)} <small>(${escapeHtml(m.author_id)}) · ${new Date(m.created_at).toISOString()}</small></header><p>${escapeHtml(m.content || '[No text content]').replace(/\n/g, '<br>')}</p>${(m.attachments || []).map(a => `<p><a href="${escapeHtml(a.url)}">${escapeHtml(a.name)}</a></p>`).join('')}</article>`).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Ticket #${ticket.ticket_id} transcript</title><style>body{font:15px system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem;background:#111827;color:#e5e7eb}h1{color:#34d399}article{border:1px solid #374151;border-radius:8px;padding:1rem;margin:1rem 0}header{font-weight:bold;color:#a7f3d0}small{font-weight:normal;color:#9ca3af}p{overflow-wrap:anywhere;line-height:1.5}a{color:#60a5fa}</style></head><body><h1>GTA V DMO · Ticket #${ticket.ticket_id}</h1><p>Customer: ${escapeHtml(ticket.customer_username)} (${escapeHtml(ticket.customer_id)})<br>Category: ${escapeHtml(ticket.category_label)}<br>Status: ${escapeHtml(ticket.status)} · Priority: ${escapeHtml(ticket.priority)}<br>Created: ${new Date(ticket.created_at).toISOString()}</p>${entries || '<p>No messages were available.</p>'}</body></html>`;
}
async function makeTranscript(interaction, ticket) {
  await interaction.deferReply({ flags: ephemeral });
  const channel = interaction.channel;
  const gathered = [];
  let before;
  for (let page = 0; page < 20; page++) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    if (!batch?.size) break;
    gathered.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  gathered.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const html = transcriptDocument(ticket, gathered.map(m => ({ author_tag: m.author.tag, author_id: m.author.id, content: m.content, attachments: [...m.attachments.values()].map(a => ({ name: a.name, url: a.url })), created_at: m.createdAt })));
  await pool.query('INSERT INTO ticket_transcripts (ticket_id,generated_by,html_content) VALUES ($1,$2,$3)', [ticket.ticket_id, interaction.user.id, html]);
  const file = new AttachmentBuilder(Buffer.from(html, 'utf8'), { name: `ticket-${ticket.ticket_id}-transcript.html` });
  await interaction.editReply({ content: `Transcript generated for ticket #${ticket.ticket_id}.`, files: [file] });
  const logFile = new AttachmentBuilder(Buffer.from(html, 'utf8'), { name: `ticket-${ticket.ticket_id}-transcript.html` });
  await logToChannel(interaction.guild, new EmbedBuilder().setColor(0x3498db).setTitle(`Transcript · Ticket #${ticket.ticket_id}`).setDescription(`Generated by <@${interaction.user.id}> for ${ticket.category_label}.`), [logFile]);
  if (await isStaff(interaction.member)) await recordActivity(ticket.guild_id, ticket.ticket_id, interaction.user.id, 'transcript_generated');
}
function vehicleModal(categoryKey) {
  const modal = new ModalBuilder().setCustomId(`ticket_form:${categoryKey}`).setTitle('Vehicle Modding Request');
  const fields = [
    ['vehicle_model', 'Vehicle & model', 'What vehicle do you want? Include its model.', TextInputStyle.Short, true],
    ['color', 'Color', 'What color would you like?', TextInputStyle.Short, true],
    ['modifications', 'Custom modifications', 'Describe the custom modifications.', TextInputStyle.Paragraph, true],
    ['references', 'Reference pictures', 'Do you have reference pictures? Share links or say no.', TextInputStyle.Paragraph, false],
    ['instructions', 'Additional instructions', 'Anything else we should know?', TextInputStyle.Paragraph, false]
  ];
  modal.addComponents(...fields.map(([id, label, placeholder, style, required]) => new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder).setStyle(style).setRequired(required).setMaxLength(style === TextInputStyle.Paragraph ? 1000 : 150))));
  return modal;
}
async function openTicket(interaction, categoryKey, form = {}) {
  const category = getCategory(categoryKey);
  if (!category) return reply(interaction, 'That ticket category is not available.');
  const blocked = await pool.query('SELECT 1 FROM ticket_blacklist WHERE guild_id=$1 AND user_id=$2', [interaction.guildId, interaction.user.id]);
  if (blocked.rowCount) return reply(interaction, 'You are currently unable to open support tickets. Please contact server management.');
  const existing = await pool.query("SELECT ticket_id,channel_id FROM tickets WHERE guild_id=$1 AND customer_id=$2 AND status='open' LIMIT 1", [interaction.guildId, interaction.user.id]);
  if (existing.rowCount) return reply(interaction, `You already have an open ticket: <#${existing.rows[0].channel_id}> (ticket #${existing.rows[0].ticket_id}).`);
  await interaction.deferReply({ flags: ephemeral });
  await pool.query(`INSERT INTO customers (guild_id,user_id,username) VALUES ($1,$2,$3)
    ON CONFLICT (guild_id,user_id) DO UPDATE SET username=EXCLUDED.username,last_seen_at=NOW()`, [interaction.guildId, interaction.user.id, interaction.user.tag]);
  const seq = await pool.query("SELECT nextval(pg_get_serial_sequence('tickets','ticket_id')) AS id");
  const ticketId = Number(seq.rows[0].id);
  const parentId = await setting(interaction.guildId, `category_${categoryKey}`);
  const overwrites = [
    { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
    { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] }
  ];
  const staffRoleIds = new Set([...(process.env.STAFF_ROLE_IDS || '').split(',').map(x => x.trim()).filter(Boolean)]);
  const configuredRole = await setting(interaction.guildId, 'staff_role_id');
  if (configuredRole) staffRoleIds.add(configuredRole);
  for (const role of interaction.guild.roles.cache.values()) if (STAFF_ROLE_NAMES.includes(role.name)) staffRoleIds.add(role.id);
  for (const roleId of staffRoleIds) overwrites.push({ id: roleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
  let channel;
  try {
    channel = await interaction.guild.channels.create({
      name: `ticket-${String(ticketId).padStart(5, '0')}-${interaction.user.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'customer'}`,
      type: ChannelType.GuildText,
      topic: `DMO ticket #${ticketId} | ${category.short} | customer ${interaction.user.id}`,
      ...(parentId ? { parent: parentId } : {}), permissionOverwrites: overwrites
    });
    await pool.query(`INSERT INTO tickets (ticket_id,guild_id,channel_id,customer_id,customer_username,category_key,category_label,request_form)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [ticketId, interaction.guildId, channel.id, interaction.user.id, interaction.user.tag, categoryKey, category.label, form]);
    await pool.query('UPDATE customers SET ticket_count=ticket_count+1,last_seen_at=NOW() WHERE guild_id=$1 AND user_id=$2', [interaction.guildId, interaction.user.id]);
    if (categoryKey === 'modded_orders') await pool.query('INSERT INTO customer_orders (guild_id,customer_id,ticket_id,description) VALUES ($1,$2,$3,$4)', [interaction.guildId, interaction.user.id, ticketId, category.label]);
    const details = Object.entries(form).filter(([,v]) => v).map(([k,v]) => `**${k.replace(/_/g, ' ')}:** ${v}`).join('\n');
    const embed = new EmbedBuilder().setColor(0x2ecc71).setTitle(`${category.emoji} ${category.short} · Ticket #${ticketId}`)
      .setDescription(`Welcome <@${interaction.user.id}>! A member of our support team will be with you shortly.\n\nPlease describe your request and include any useful details or images.${details ? `\n\n**Request details**\n${details}` : ''}`)
      .addFields({ name: 'Customer', value: `${interaction.user} · ${interaction.user.tag}`, inline: true }, { name: 'Status', value: '🟢 Open', inline: true });
    await channel.send({ content: `<@${interaction.user.id}>`, embeds: [embed], components: ticketControls() });
    await interaction.editReply({ content: `Your private ticket has been created: ${channel} (ticket #${ticketId}).` });
    await logToChannel(interaction.guild, new EmbedBuilder().setColor(0x2ecc71).setTitle(`Ticket #${ticketId} opened`).setDescription(`${channel} · ${category.label}\nCustomer: <@${interaction.user.id}>`));
  } catch (error) {
    if (channel) await channel.delete('Ticket creation failed').catch(() => {});
    console.error('Ticket creation failed:', error);
    await interaction.editReply({ content: 'I could not create the ticket. Please check my channel permissions or contact staff.' }).catch(() => {});
    throw error;
  }
}
async function closeTicket(interaction, ticket) {
  if (!(await isStaff(interaction.member)) && interaction.user.id !== ticket.customer_id) return reply(interaction, 'Only the ticket customer or staff can close this ticket.');
  if (ticket.status === 'closed') return reply(interaction, 'This ticket is already closed.');
  await pool.query("UPDATE tickets SET status='closed',closed_at=NOW(),last_activity_at=NOW() WHERE ticket_id=$1", [ticket.ticket_id]);
  await interaction.channel.permissionOverwrites.edit(ticket.customer_id, { SendMessages: false, ViewChannel: true }).catch(err => console.error(err));
  await interaction.channel.setName(`closed-${String(ticket.ticket_id).padStart(5, '0')}`).catch(() => {});
  if (await isStaff(interaction.member)) await recordActivity(ticket.guild_id, ticket.ticket_id, interaction.user.id, 'closed');
  await interaction.channel.send({ embeds: [new EmbedBuilder().setColor(0xe74c3c).setTitle(`Ticket #${ticket.ticket_id} closed`).setDescription(`Closed by ${interaction.user}. Staff can use \/reopen to reopen it.`)] });
  await logToChannel(interaction.guild, new EmbedBuilder().setColor(0xe74c3c).setTitle(`Ticket #${ticket.ticket_id} closed`).setDescription(`${interaction.channel} · Closed by ${interaction.user}`));
  return reply(interaction, `Ticket #${ticket.ticket_id} has been closed.`);
}
async function reopenTicket(interaction, ticket) {
  if (!(await requireStaff(interaction))) return;
  if (ticket.status === 'open') return reply(interaction, 'This ticket is already open.');
  await pool.query("UPDATE tickets SET status='open',closed_at=NULL,last_activity_at=NOW() WHERE ticket_id=$1", [ticket.ticket_id]);
  await interaction.channel.permissionOverwrites.edit(ticket.customer_id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true });
  await interaction.channel.setName(`ticket-${String(ticket.ticket_id).padStart(5, '0')}`).catch(() => {});
  await recordActivity(ticket.guild_id, ticket.ticket_id, interaction.user.id, 'reopened');
  await interaction.channel.send(`🔓 Ticket #${ticket.ticket_id} was reopened by ${interaction.user}.`);
  return reply(interaction, `Ticket #${ticket.ticket_id} reopened.`);
}

client.once('ready', () => console.log(`Logged in as ${client.user.tag}`));
client.on('guildMemberAdd', async member => {
  try {
    const id = await setting(member.guild.id, 'welcome_channel_id') || process.env.WELCOME_CHANNEL_ID;
    const channel = id ? await member.guild.channels.fetch(id).catch(() => null) : member.guild.systemChannel;
    if (channel?.isTextBased()) await channel.send({ embeds: [new EmbedBuilder().setColor(0x2ecc71).setTitle('🚗 Welcome to GTA V DMO Car Modding!').setDescription(`Welcome ${member} to **${member.guild.name}**! Need vehicle support? Use the ticket panel or \/newticket.`)] });
  } catch (error) { console.error('Welcome message failed:', error); }
});
client.on('messageCreate', async message => {
  if (!message.guild || message.author.bot) return;
  try {
    const ticket = await getTicket(message.channelId);
    if (!ticket) return;
    await pool.query(`INSERT INTO ticket_messages (ticket_id,discord_message_id,author_id,author_tag,content,attachments,created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (discord_message_id) DO NOTHING`, [ticket.ticket_id, message.id, message.author.id, message.author.tag, message.content || '', [...message.attachments.values()].map(a => ({ name: a.name, url: a.url })), message.createdAt]);
    await pool.query('UPDATE tickets SET last_activity_at=NOW() WHERE ticket_id=$1', [ticket.ticket_id]);
  } catch (error) { console.error('Could not persist ticket message:', error); }
});

client.on('interactionCreate', async interaction => {
  try {
    if (interaction.isStringSelectMenu() && interaction.customId === 'ticket_category_select') {
      const key = interaction.values[0];
      if (key === 'vehicle_modding') return interaction.showModal(vehicleModal(key));
      return openTicket(interaction, key);
    }
    if (interaction.isModalSubmit() && interaction.customId.startsWith('ticket_form:')) {
      const form = Object.fromEntries(['vehicle_model','color','modifications','references','instructions'].map(k => [k, interaction.fields.getTextInputValue(k)]));
      return openTicket(interaction, interaction.customId.split(':')[1], form);
    }
    if (interaction.isButton() && ['ticket_claim','ticket_close'].includes(interaction.customId)) {
      const ticket = await getTicket(interaction.channelId);
      if (!ticket) return reply(interaction, 'This ticket record could not be found.');
      if (interaction.customId === 'ticket_close') return closeTicket(interaction, ticket);
      if (!(await requireStaff(interaction))) return;
      if (ticket.status !== 'open') return reply(interaction, 'Reopen this ticket before claiming it.');
      await pool.query('UPDATE tickets SET assigned_staff_id=$1,last_activity_at=NOW() WHERE ticket_id=$2', [interaction.user.id, ticket.ticket_id]);
      await recordActivity(ticket.guild_id, ticket.ticket_id, interaction.user.id, 'claimed');
      await interaction.channel.send(`🙋 ${interaction.user} claimed ticket #${ticket.ticket_id}.`);
      return reply(interaction, `You claimed ticket #${ticket.ticket_id}.`);
    }
    if (!interaction.isChatInputCommand()) return;
    const command = interaction.commandName;
    if (command === 'createpanel') {
      if (!(await canManage(interaction.member))) return reply(interaction, 'Only server administrators can create the ticket panel.');
      await interaction.channel.send(panelPayload());
      return reply(interaction, 'Ticket panel posted.');
    }
    if (command === 'newticket') {
      const key = interaction.options.getString('category');
      if (key === 'vehicle_modding') return interaction.showModal(vehicleModal(key));
      return openTicket(interaction, key);
    }
    if (command === 'setstaff' || command === 'setcategory' || command === 'setlogs' || command === 'setwelcome' || command === 'blacklist' || command === 'unblacklist' || command === 'setuproles') {
      if (!(await canManage(interaction.member))) return reply(interaction, 'Only server administrators can use this configuration command.');
      if (command === 'setstaff') {
        const role = interaction.options.getRole('role'); await setSetting(interaction.guildId, 'staff_role_id', role.id); return reply(interaction, `Ticket staff role set to ${role}.`);
      }
      if (command === 'setcategory') {
        const key = interaction.options.getString('ticket_type'), channel = interaction.options.getChannel('channel_category');
        await setSetting(interaction.guildId, `category_${key}`, channel.id); return reply(interaction, `${getCategory(key).label} tickets will be created under ${channel}.`);
      }
      if (command === 'setlogs' || command === 'setwelcome') {
        const channel = interaction.options.getChannel('channel'); const key = command === 'setlogs' ? 'logs_channel_id' : 'welcome_channel_id';
        await setSetting(interaction.guildId, key, channel.id); return reply(interaction, `${command === 'setlogs' ? 'Ticket log' : 'Welcome'} channel set to ${channel}.`);
      }
      if (command === 'blacklist') {
        const user = interaction.options.getUser('member'), reason = interaction.options.getString('reason') || '';
        await pool.query(`INSERT INTO ticket_blacklist (guild_id,user_id,reason,created_by) VALUES ($1,$2,$3,$4)
          ON CONFLICT (guild_id,user_id) DO UPDATE SET reason=EXCLUDED.reason,created_by=EXCLUDED.created_by,created_at=NOW()`, [interaction.guildId,user.id,reason,interaction.user.id]);
        return reply(interaction, `${user} is now blocked from opening tickets.${reason ? ` Reason: ${reason}` : ''}`);
      }
      if (command === 'unblacklist') {
        const user = interaction.options.getUser('member'); const result = await pool.query('DELETE FROM ticket_blacklist WHERE guild_id=$1 AND user_id=$2', [interaction.guildId,user.id]);
        return reply(interaction, result.rowCount ? `${user} can open tickets again.` : `${user} was not on the blacklist.`);
      }
      const created = [];
      for (const name of [...STAFF_ROLE_NAMES, 'Customer']) {
        let role = interaction.guild.roles.cache.find(r => r.name === name);
        if (!role) role = await interaction.guild.roles.create({ name, permissions: [], reason: 'GTA V DMO ticket bot role setup' });
        created.push(role.name);
      }
      return reply(interaction, `Standard roles are ready: ${created.join(', ')}. Review their permissions and hierarchy manually.`);
    }
    if (command === 'ticketstats') {
      if (!(await requireStaff(interaction))) return;
      const { rows } = await pool.query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status='open')::int AS open,
        COUNT(*) FILTER (WHERE status='closed')::int AS closed FROM tickets WHERE guild_id=$1`, [interaction.guildId]);
      const embed = new EmbedBuilder().setColor(0x3498db).setTitle('📊 Ticket Statistics').addFields(
        { name: 'Total Tickets', value: String(rows[0].total), inline: true }, { name: 'Open', value: String(rows[0].open), inline: true }, { name: 'Closed', value: String(rows[0].closed), inline: true });
      return interaction.reply({ embeds: [embed], flags: ephemeral });
    }
    if (command === 'staffactivity') {
      if (!(await requireStaff(interaction))) return;
      const { rows } = await pool.query('SELECT staff_id,action,ticket_id,created_at FROM staff_activity WHERE guild_id=$1 ORDER BY created_at DESC LIMIT 10', [interaction.guildId]);
      return reply(interaction, rows.length ? rows.map(r => `• <@${r.staff_id}> **${r.action}**${r.ticket_id ? ` · ticket #${r.ticket_id}` : ''} · <t:${Math.floor(new Date(r.created_at).getTime()/1000)}:R>`).join('\n') : 'No staff activity has been recorded yet.');
    }
    if (['claim','assign','close','reopen','add','remove','transcript','priority'].includes(command)) {
      const ticket = await requireTicket(interaction); if (!ticket) return;
      if (command === 'close') return closeTicket(interaction, ticket);
      if (command === 'reopen') return reopenTicket(interaction, ticket);
      if (command === 'claim' || command === 'assign') {
        if (!(await requireStaff(interaction))) return;
        const user = command === 'assign' ? interaction.options.getUser('member') : interaction.user;
        if (command === 'assign' && !await isStaff(await interaction.guild.members.fetch(user.id).catch(() => null))) return reply(interaction, 'The selected member does not have a staff role.');
        await pool.query('UPDATE tickets SET assigned_staff_id=$1,last_activity_at=NOW() WHERE ticket_id=$2', [user.id, ticket.ticket_id]);
        await recordActivity(ticket.guild_id, ticket.ticket_id, interaction.user.id, command === 'claim' ? 'claimed' : 'assigned', { assigned_to: user.id });
        await interaction.channel.send(`🙋 Ticket #${ticket.ticket_id} assigned to ${user} by ${interaction.user}.`);
        return reply(interaction, `Ticket #${ticket.ticket_id} assigned to ${user}.`);
      }
      if (command === 'add' || command === 'remove') {
        if (!(await isStaff(interaction.member)) && interaction.user.id !== ticket.customer_id) return reply(interaction, 'Only the ticket customer or staff can manage ticket access.');
        const user = interaction.options.getUser('member');
        if (command === 'remove' && user.id === ticket.customer_id) return reply(interaction, 'The ticket owner cannot be removed. Close the ticket instead.');
        await interaction.channel.permissionOverwrites[command === 'add' ? 'edit' : 'delete'](user.id, ...(command === 'add' ? [{ ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true }] : [])).catch(async () => {});
        if (await isStaff(interaction.member)) await recordActivity(ticket.guild_id, ticket.ticket_id, interaction.user.id, command === 'add' ? 'member_added' : 'member_removed', { member_id: user.id });
        return reply(interaction, `${user} ${command === 'add' ? 'was added to' : 'was removed from'} the ticket.`);
      }
      if (command === 'transcript') {
        if (!(await isStaff(interaction.member)) && interaction.user.id !== ticket.customer_id) return reply(interaction, 'Only the ticket customer or staff can generate a transcript.');
        return makeTranscript(interaction, ticket);
      }
      if (command === 'priority') {
        if (!(await requireStaff(interaction))) return;
        const level = interaction.options.getString('level');
        await pool.query('UPDATE tickets SET priority=$1,last_activity_at=NOW() WHERE ticket_id=$2', [level,ticket.ticket_id]);
        await recordActivity(ticket.guild_id,ticket.ticket_id,interaction.user.id,'priority_changed',{priority:level});
        await interaction.channel.send(`Ticket priority set to **${level.toUpperCase()}** by ${interaction.user}.`);
        return reply(interaction, `Ticket #${ticket.ticket_id} priority set to ${level}.`);
      }
    }
  } catch (error) {
    console.error('Interaction error:', error);
    if (interaction.isRepliable()) await reply(interaction, 'Something went wrong while processing that request. Please check the bot logs or contact an administrator.').catch(() => {});
  }
});

async function main() {
  if (!process.env.DISCORD_TOKEN || !process.env.DATABASE_URL) throw new Error('DISCORD_TOKEN and DATABASE_URL are required.');
  await initialize();
  console.log('PostgreSQL schema is ready.');
  await client.login(process.env.DISCORD_TOKEN);
}
main().catch(error => { console.error('Startup failed:', error); process.exitCode = 1; });
process.on('SIGINT', async () => { await client.destroy(); await pool.end(); process.exit(0); });
process.on('SIGTERM', async () => { await client.destroy(); await pool.end(); process.exit(0); });
