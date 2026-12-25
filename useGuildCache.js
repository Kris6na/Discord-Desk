import { useState, useEffect, useMemo } from 'react';
import Cache from '@react-native-async-storage/async-storage';
import { botGuildCacheKey } from './configHelpers';

// Local AsyncStorage cache reader for a bot's added servers (no background network sync).
export function useGuildCache(bot) {
  const [list, setList] = useState([]);
  const [roles, setRoles] = useState([]);
  const [members, setMembers] = useState([]);
  const [emojis, setEmojis] = useState([]);
  const [tiers, setTiers] = useState({});

  const botId = bot?.id || '';
  const serversKey = useMemo(
    () => JSON.stringify(Array.isArray(bot?.servers) ? bot.servers : []),
    [bot?.servers]
  );

  useEffect(() => {
    let cancelled = false;

    (async () => {
      if (!botId) {
        setList([]);
        setRoles([]);
        setMembers([]);
        setEmojis([]);
        return;
      }

      const addedServers = JSON.parse(serversKey);
      if (!addedServers.length) {
        setList([]);
        setRoles([]);
        setMembers([]);
        setEmojis([]);
        return;
      }

      const allowedIds = new Set(addedServers.map((sItem) => sItem.id));
      const mergedList = [];
      const mergedRoles = [];
      const mergedMembers = [];
      const mergedEmojis = [];
      const mergedTiers = {};

      for (const srv of addedServers) {
        try {
          const raw = await Cache.getItem(botGuildCacheKey(botId, srv.id));
          const parsed = raw ? JSON.parse(raw) : null;
          if (parsed) {
            mergedTiers[srv.id] = parsed.premiumTier;
            const gName = srv.name || `Server (${srv.id})`;
            (parsed.list || []).forEach((x) => {
              if (x.guildId && x.guildId !== srv.id) return;
              mergedList.push({
                ...x,
                guild: x.guild || gName,
                guildId: srv.id,
                name: `${x.label || x.name} in ${gName}`,
              });
            });
            (parsed.roles || []).forEach((r) => {
              if (r.guildId && r.guildId !== srv.id) return;
              mergedRoles.push({ ...r, guild: r.guild || gName, guildId: srv.id });
            });
            (parsed.members || []).forEach((m) => {
              if (m.guildId && m.guildId !== srv.id) return;
              mergedMembers.push({ ...m, guild: m.guild || gName, guildId: srv.id });
            });
            (parsed.emojis || []).forEach((e) => {
              if (e.guildId && e.guildId !== srv.id) return;
              mergedEmojis.push({ ...e, guild: e.guild || gName, guildId: srv.id });
            });
          }
        } catch {}
      }

      if (!cancelled) {
        setList(mergedList.filter((x) => allowedIds.has(x.guildId)));
        setRoles(mergedRoles.filter((x) => allowedIds.has(x.guildId)));
        setMembers(mergedMembers.filter((x) => allowedIds.has(x.guildId)));
        setEmojis(mergedEmojis.filter((x) => allowedIds.has(x.guildId)));
        setTiers(mergedTiers);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [botId, serversKey]);

  return { list, roles, members, emojis, tiers };
}
