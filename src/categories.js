const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

const CATEGORIES = [
  { key: 'vehicle_modding', label: '🚗 Vehicle Modding', short: 'Vehicle Modding', emoji: '🚗' },
  { key: 'modded_cars', label: '💎 Modded Cars', short: 'Modded Cars', emoji: '💎' },
  { key: 'custom_paint', label: '🎨 Custom Paint Jobs', short: 'Custom Paint Jobs', emoji: '🎨' },
  { key: 'vehicle_upgrades', label: '🔧 Vehicle Upgrades', short: 'Vehicle Upgrades', emoji: '🔧' },
  { key: 'modded_orders', label: '📦 Modded Vehicle Orders', short: 'Modded Vehicle Orders', emoji: '📦' },
  { key: 'pricing_payments', label: '💰 Pricing & Payments', short: 'Pricing & Payments', emoji: '💰' },
  { key: 'general_support', label: '❓ General Support', short: 'General Support', emoji: '❓' },
  { key: 'report_problem', label: '🚨 Report a Problem', short: 'Report a Problem', emoji: '🚨' }
];
const STAFF_ROLE_NAMES = ['Owner', 'Co-Owner', 'Management', 'Head Administrator', 'Administrator', 'Moderator', 'DMO Technician', 'Support Team'];
const getCategory = key => CATEGORIES.find(c => c.key === key);

function panelPayload() {
  const embed = new EmbedBuilder()
    .setColor(0x2ecc71)
    .setTitle('🚗 GTA V DMO CAR MODDING')
    .setDescription('Welcome to our official vehicle modding support center!\n\nNeed a custom vehicle, modded car, paint job, or assistance?\nSelect a category below to create a private support ticket.')
    .setFooter({ text: 'GTA V DMO • Support Center' });
  const menu = new StringSelectMenuBuilder().setCustomId('ticket_category_select').setPlaceholder('Choose a support category…')
    .addOptions(CATEGORIES.map(c => ({ label: c.short, value: c.key, emoji: c.emoji, description: `Open a ${c.short.toLowerCase()} ticket` })));
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

function ticketControls() {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket_claim').setLabel('Claim').setEmoji('🙋').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('ticket_close').setLabel('Close').setEmoji('🔒').setStyle(ButtonStyle.Danger)
  )];
}

module.exports = { CATEGORIES, STAFF_ROLE_NAMES, getCategory, panelPayload, ticketControls };
