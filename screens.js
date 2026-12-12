import { useState, useEffect } from 'react';
import Cache from '@react-native-async-storage/async-storage';
import { Text, View, Alert, Switch } from 'react-native';
import { Field, Button, Section, s, c } from './ui';
import { fromMessage } from './load';
import Preview from './preview';
import { Embeds, Blocks } from './editors';
import { discord, buildMessage, check, webhook, editBody, isWebhook } from './api';

export function Compose({ cfg }) {
  const [type, setType] = useState('Plain');
  const [channel, setChannel] = useState(cfg.channel || '');
  const [list, setList] = useState([]);
  const [f, setF] = useState({});
  const [mentions, setMentions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [useHook, setUseHook] = useState(false);
  const [editing, setEditing] = useState(null);
  const [link, setLink] = useState('');
  const [view, setView] = useState('Editor');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    Cache.getItem('draft').then((v) => { if (v) { const d = JSON.parse(v); setType(d.type); setF(d.f); setEditing(d.editing || null); } })
      .catch(() => {}).finally(() => setReady(true));
  }, []);
  useEffect(() => { if (ready) Cache.setItem('draft', JSON.stringify({ type, f, editing })).catch(() => {}); }, [type, f, editing, ready]);
  const toggle = (k, label) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 8 }}>
      <Text style={s.text}>{label}</Text>
      <Switch value={!!f[k]} onValueChange={set(k)} trackColor={{ true: c.accent }} />
    </View>
  );
  const clear = () => Alert.alert('Clear this draft?', '', [{ text: 'Cancel' }, { text: 'Clear', onPress: () => { setF({}); setEditing(null); } }]);
  const set = (k) => (v) => setF((old) => ({ ...old, [k]: v }));
  const [open, setOpen] = useState(false);
  const [updated, setUpdated] = useState(null);
  const [loading, setLoading] = useState(false);
  const picked = list.find((x) => x.id === channel);
  const bot = (cfg.token || '').split('.')[0];
  useEffect(() => {
    Cache.getItem('channels').then((v) => {
      const saved = v && JSON.parse(v);
      if (saved && saved.bot === bot) { setList(saved.list); setUpdated(saved.time); }
    }).catch(() => {});
  }, []);

  const message = buildMessage(type, f, mentions);
  const problem = check(message);
  async function load() {
    setLoading(true);
    try {
      const guilds = await discord(cfg.token, '/users/@me/guilds');
      const all = [];
      for (const g of guilds) {
        const chs = await discord(cfg.token, `/guilds/${g.id}/channels`);
        chs.filter((x) => x.type === 0 || x.type === 5)
          .forEach((x) => all.push({ id: x.id, name: `#${x.name} in ${g.name}` }));
      }
      setList(all);
      const time = new Date().toLocaleString();
      setUpdated(time);
      Cache.setItem('channels', JSON.stringify({ bot, time, list: all })).catch(() => {});
    } catch (e) { Alert.alert('Could not load channels', e.message); }
    setLoading(false);
  }
  const hooked = editing ? editing.hook : useHook && isWebhook(cfg.webhook);
  const wrongType = editing?.v2 && type !== 'Components';
  async function send() {
    setBusy(true);
    try {
      if (editing) {
        const body = editBody(message);
        if (editing.hook) await webhook(cfg.webhook, { id: editing.id, body, method: 'PATCH' });
        else await discord(cfg.token, `/channels/${editing.channel}/messages/${editing.id}`, body, 'PATCH');
      } else if (hooked) {
        await webhook(cfg.webhook, { body: { ...message, username: f.username || undefined, avatar_url: f.avatar || undefined } });
      } else await discord(cfg.token, `/channels/${channel}/messages`, message);
      setF({}); setEditing(null);
      Alert.alert(editing ? 'Message updated' : 'Message sent');
    } catch (e) { Alert.alert(editing ? 'Message not updated' : 'Message not sent', e.message); }
    setBusy(false);
  }
  async function loadMessage() {
    const ids = link.match(/\d{15,}/g) || [];
    const id = ids[ids.length - 1];
    const from = ids.length > 1 ? ids[ids.length - 2] : channel;
    const hook = useHook && isWebhook(cfg.webhook);
    if (!id || (!hook && !from)) return Alert.alert('Paste a message link');
    try {
      const msg = hook ? await webhook(cfg.webhook, { id, method: 'GET' }) : await discord(cfg.token, `/channels/${from}/messages/${id}`);
      const d = fromMessage(msg);
      setType(d.type); setF(d.f); setLink(''); setView('Editor');
      setEditing({ id, channel: from, hook, v2: d.type === 'Components' });
    } catch (e) { Alert.alert('Could not load message', e.message); }
  }
  const askLoad = () => Alert.alert('Load this message?', 'It replaces your current draft.', [{ text: 'Cancel' }, { text: 'Load', onPress: loadMessage }]);
  const confirm = () => Alert.alert(editing ? 'Save changes to this message?' : 'Send this message?',
    hooked ? 'Through your webhook' : picked?.name || `Channel ${editing?.channel || channel}`,
    [{ text: 'Cancel' }, { text: editing ? 'Save' : 'Send', onPress: send }]);

  return (
    <View>
      {isWebhook(cfg.webhook) && !editing && <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 8 }}>
        <Text style={s.text}>Use webhook</Text>
        <Switch value={useHook} onValueChange={setUseHook} trackColor={{ true: c.accent }} />
      </View>}
      {hooked && !editing && <>
        <Field label="Display name (optional)" value={f.username || ''} onChangeText={set('username')} maxLength={80} />
        <Field label="Avatar URL (optional)" value={f.avatar || ''} onChangeText={set('avatar')} />
      </>}
      <Section title="Edit a sent message">
        <Field label="Message link" value={link} onChangeText={setLink} />
        <Button quiet title="Load message" disabled={!link} onPress={askLoad} />
      </Section>
      {editing && <Text style={s.muted}>Editing a sent message. Use Clear all to cancel.</Text>}
      <Field label="Channel ID" value={channel} onChangeText={setChannel} keyboardType="number-pad" />
      {picked && <Text style={s.muted}>{picked.name}</Text>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 2 }}><Button quiet title={open ? 'Hide channels' : 'Choose channel'}
          onPress={() => { setOpen(!open); if (!open && !list.length && cfg.token) load(); }} /></View>
        <View style={{ flex: 1 }}><Button quiet title={loading ? 'Loading…' : '↻ Refresh'} onPress={load} disabled={loading || !cfg.token} /></View>
      </View>
      {updated && <Text style={s.muted}>Channel list updated {updated}</Text>}
      {open && list.map((x) => <Button key={x.id} quiet={x.id !== channel} title={x.name} onPress={() => { setChannel(x.id); setOpen(false); }} />)}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        {['Plain', 'Embed', 'Components'].map((t) => (
          <View key={t} style={{ flex: 1 }}><Button quiet={t !== type} title={t === 'Components' ? 'V2' : t} onPress={() => setType(t)} /></View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginVertical: 8 }}>
        {['Editor', 'Preview'].map((v) => <View key={v} style={{ flex: 1 }}><Button quiet={v !== view} title={v} onPress={() => setView(v)} /></View>)}
      </View>
      {view === 'Preview' ? <Preview message={message} channels={list} /> : <>
        {type === 'Plain' && <Field label="Content" multiline value={f.body || ''} onChangeText={set('body')} autoCapitalize="sentences" maxLength={2000} />}
        {type === 'Embed' && <>
          <Field label="Content" multiline value={f.above || ''} onChangeText={set('above')} maxLength={2000} />
          <Embeds embeds={f.embeds || []} onChange={set('embeds')} />
        </>}
        {type === 'Components' && <Blocks blocks={f.blocks || []} onChange={set('blocks')} />}
        {toggle('silent', 'Send without notification')}
        {type === 'Plain' && toggle('noPreview', 'Hide link previews')}
        <Button quiet title="Clear all" onPress={clear} />
      </>}
      {problem ? <Text style={s.muted}>{problem}</Text> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 12 }}>
        <Text style={s.text}>Allow mentions to ping</Text>
        <Switch value={mentions} onValueChange={setMentions} trackColor={{ true: c.accent }} />
      </View>
      <Button title={busy ? 'Working…' : editing ? 'Save changes' : 'Send message'} onPress={confirm} disabled={busy || !!problem || wrongType || (hooked ? !isWebhook(cfg.webhook) : !cfg.token || !(editing || channel))} />
      {wrongType && <Text style={s.muted}>A V2 message can't change to another type.</Text>}
      {!cfg.token && !hooked && <Text style={s.muted}>Add your bot token in Settings first.</Text>}
    </View>
  );
}

export function Settings({ cfg, save }) {
  const [d, setD] = useState(cfg);
  const field = (k, label, extra) => <Field label={label} value={d[k] || ''} onChangeText={(v) => setD({ ...d, [k]: v.trim() })} {...extra} />;
  return (
    <View>
      {field('token', 'Bot token', { secureTextEntry: true })}
      {field('channel', 'Default channel ID')}
      {field('webhook', 'Webhook URL (optional)', { secureTextEntry: true })}
      <Button title="Save settings" onPress={() => save(d)} />
    </View>
  );
}
