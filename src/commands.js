const {
  ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder
} = require("discord.js");

const actions = {
  ban: {
    description: "Bane um membro do servidor",
    permission: PermissionFlagsBits.BanMembers,
    canApply: member => member.bannable,
    apply: (member, reason) => member.ban({ reason })
  },
  kick: {
    description: "Expulsa um membro do servidor",
    permission: PermissionFlagsBits.KickMembers,
    canApply: member => member.kickable,
    apply: (member, reason) => member.kick(reason)
  },
  mute: {
    description: "Aplica um castigo temporário a um membro",
    permission: PermissionFlagsBits.ModerateMembers,
    canApply: member => member.moderatable,
    apply: (member, reason, minutes) => member.timeout(minutes * 60_000, reason)
  }
};

const commands = Object.entries(actions).map(([name, action]) => {
  const command = new SlashCommandBuilder()
    .setName(name)
    .setDescription(action.description)
    .setDefaultMemberPermissions(action.permission)
    .addUserOption(option => option.setName("membro")
      .setDescription("Membro do Nox Hub").setRequired(true))
    .addStringOption(option => option.setName("motivo")
      .setDescription("Motivo da ação").setRequired(true).setMaxLength(400));

  if (name === "mute") {
    command.addIntegerOption(option => option.setName("minutos")
      .setDescription("Duração do castigo em minutos").setRequired(true)
      .setMinValue(1).setMaxValue(40_320));
  }
  return command.toJSON();
});

async function writeModLog(guild, content) {
  const channelId = process.env.MOD_LOG_CHANNEL_ID;
  if (!channelId) return "Configure MOD_LOG_CHANNEL_ID para registrar ações da staff.";

  try {
    const channel = await guild.channels.fetch(channelId);
    if (channel?.type !== ChannelType.GuildText ||
        channel.permissionsFor(guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) !== false) {
      return "O canal de registro precisa ser um canal de texto privado deste servidor.";
    }
    await channel.send({ content, allowedMentions: { parse: [] } });
    return "";
  } catch (error) {
    console.error("NOX: falha no registro de moderação:", error.message);
    return "A ação foi aplicada. Confira o acesso do NOX ao canal de registro.";
  }
}

async function handle(interaction) {
  const { commandName, guild, memberPermissions, options, user } = interaction;
  if (!guild || guild.id !== process.env.GUILD_ID || !Object.hasOwn(actions, commandName)) return;

  const action = actions[commandName];
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (!memberPermissions?.has(action.permission)) {
    return interaction.editReply("Você não tem permissão para usar este comando.");
  }

  const targetUser = options.getUser("membro", true);
  if ([user.id, guild.ownerId, interaction.client.user.id].includes(targetUser.id)) {
    return interaction.editReply("Esse membro não pode ser moderado por este comando.");
  }

  const reason = options.getString("motivo", true).trim();
  if (!reason) return interaction.editReply("Informe um motivo para a ação.");

  let target;
  try {
    target = await guild.members.fetch({ user: targetUser.id, force: true });
  } catch (error) {
    if (error.code !== 10007) throw error;
    return interaction.editReply("Esse usuário não é mais membro do servidor.");
  }

  const moderator = await guild.members.fetch({ user: user.id, force: true });
  if (!moderator.permissions.has(action.permission)) {
    return interaction.editReply("Você não tem permissão para usar este comando.");
  }
  if (user.id !== guild.ownerId && moderator.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    return interaction.editReply("Seu cargo precisa estar acima do cargo do membro.");
  }
  if (!action.canApply(target)) {
    return interaction.editReply("O NOX não pode moderar esse membro. Confira os cargos e as permissões do bot.");
  }

  const minutes = commandName === "mute" ? options.getInteger("minutos", true) : null;
  await action.apply(target, `NOX | Moderador ${user.id} | ${reason}`, minutes);
  const duration = minutes === null ? "" : ` por ${minutes} min`;
  const result = `/${commandName} aplicado a <@${target.id}>${duration}.`;
  const log = `**${result}**\nMembro: ${target.id}\nModerador: <@${user.id}> (${user.id})\nMotivo: ${reason}`;
  const logWarning = await writeModLog(guild, log);
  await interaction.editReply({
    content: logWarning ? `${result}\n${logWarning}` : result,
    allowedMentions: { parse: [] }
  });
}

module.exports = { commands, handle };
