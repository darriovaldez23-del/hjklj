const { PermissionFlagsBits } = require('discord.js');
const { setting } = require('./db');
const { STAFF_ROLE_NAMES } = require('./categories');

async function isStaff(member) {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  const ids = (process.env.STAFF_ROLE_IDS || '').split(',').map(x => x.trim()).filter(Boolean);
  const configured = await setting(member.guild.id, 'staff_role_id');
  const allow = new Set([...ids, ...(configured ? [configured] : [])]);
  return member.roles.cache.some(role => allow.has(role.id) || STAFF_ROLE_NAMES.includes(role.name));
}

async function canManage(member) {
  return !!member && (member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild));
}

module.exports = { isStaff, canManage };
