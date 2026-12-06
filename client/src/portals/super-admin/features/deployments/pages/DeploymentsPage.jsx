import { useState } from 'react';
import { api } from '../../../../../shared/lib/api';
import { useApi } from '../../../../../shared/hooks/useApi';
import { useToast } from '../../../../../shared/components/Toast';
import PageHeader from '../../../../../shared/components/PageHeader';
import Card from '../../../../../shared/components/Card';
import Button from '../../../../../shared/components/Button';
import Drawer from '../../../../../shared/components/Drawer';
import FormField from '../../../../../shared/components/FormField';
import StatusBadge from '../../../../../shared/components/StatusBadge';
import ConfirmDialog from '../../../../../shared/components/ConfirmDialog';
import EmptyState from '../../../../../shared/components/EmptyState';
import Skeleton from '../../../../../shared/components/Skeleton';
import ErrorPanel from '../../../../../shared/components/ErrorPanel';
import SitePreview from '../../../../../shared/components/SitePreview';
import DevicePreview from '../../../../../shared/components/DevicePreview';
// SitePreview lives with the Admin designer; the Super Admin reads the same design JSON as a plain change summary + raw preview.
const B = '/api/super-admin/deployments';
/** Each club's website link (/club/<slug>). The Super Admin copies it and gives it to the club owner. */
function ClubLinks() {
  const toast = useToast(); const clubs = useApi(`${B}/clubs`, null, { events: ['site.deployed'] }); const [edit, setEdit] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const url = c => `${window.location.origin}${c.link_path}`;
  const copy = async c => { try { await navigator.clipboard.writeText(url(c)); toast.ok('Link copied. Send it to the club owner.'); } catch { toast.error('Copy did not work. Select the link and copy it.'); } };
  const save = async () => { setBusy(true); setErr(''); try { await api.put(`${B}/clubs/${edit.id}/link`, { slug: edit.slug }); toast.ok('Link changed. The old link no longer works.'); setEdit(null); clubs.reload(); } catch (e) { setErr((e.fields && e.fields.slug) || e.message); } finally { setBusy(false); } };
  if (clubs.loading) return <Skeleton lines={2} />; if (clubs.error) return <ErrorPanel error={clubs.error} onRetry={clubs.reload} />;
  return <><div className="grid gap-3 sm:grid-cols-2">{(clubs.data || []).map(c => <Card key={c.id} className="space-y-2">
    <div className="flex justify-between gap-2"><p className="font-semibold">{c.name}</p><StatusBadge status={c.published ? 'live' : 'draft'} /></div>
    <p className="font-mono text-sm break-all">{url(c)}</p>
    <p className="text-sm muted">{c.published ? `Showing deployed version ${c.live_version}.` : 'Nothing deployed yet: the link shows "not published yet".'}</p>
    <div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => copy(c)}>Copy link</Button>{c.published && <Button variant="ghost" onClick={() => window.open(url(c), '_blank', 'noopener')}>Open</Button>}<Button variant="ghost" onClick={() => { setEdit({ id: c.id, slug: c.slug, name: c.name }); setErr(''); }}>Change link name</Button></div>
  </Card>)}</div>
  <Drawer open={!!edit} onClose={() => setEdit(null)} title={edit ? `Website link for ${edit.name}` : ''} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button loading={busy} onClick={save}>Save link</Button></>}>{edit && <div className="space-y-3"><FormField label="Link name" value={edit.slug} onChange={e => setEdit({ ...edit, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} error={err} helper="3 to 40 lowercase letters, numbers or dashes." /><p className="text-sm muted break-all">{window.location.origin}/club/{edit.slug}</p><p className="text-sm">If you change it, send the new link to the club owner. The old link stops working.</p></div>}</Drawer></>;
}
export default function DeploymentsPage() {
  const toast = useToast(); const q = useApi(`${B}/queue`, null, { events: ['notification.new'] }); const h = useApi(`${B}/history`); const [prev, setPrev] = useState(null); const [act, setAct] = useState(null); const [note, setNote] = useState(''); const [rb, setRb] = useState(null); const [busy, setBusy] = useState(false);
  const run = async () => { if (['changes', 'reject'].includes(act.kind) && !note.trim()) return toast.error('Please write a reason.'); setBusy(true); try { await api.post(`${B}/${act.v.id}/${act.kind}`, { note }); toast.ok({ approve: 'Design approved. It is not live until you deploy it.', deploy: 'Approved design is live.', changes: 'Changes requested.', reject: 'Design rejected.' }[act.kind]); setAct(null); q.reload(); h.reload(); } catch (e) { toast.error(e.message); } finally { setBusy(false); } };
  const openPrev = async v => { try { const r = await api.get(`${B}/${v.id}/preview`); setPrev({ v, config: r.config, clubId: r.club_id }); } catch (e) { toast.error(e.message); } };
  const items = q.data || []; const waiting = items.filter(v => v.status === 'submitted'); const ready = items.filter(v => v.status === 'approved');
  const cards = (versions, action) => <div className="grid gap-3 sm:grid-cols-2">{versions.map(v => <Card key={v.id} className="space-y-2"><div className="flex justify-between gap-2"><p className="font-semibold">{v.club_name} · Version {v.version_no}</p><StatusBadge status={v.status} /></div>{v.note && <p>Note: {v.note}</p>}<ul className="list-disc pl-5 text-sm">{v.change_summary.map(c => <li key={c}>{c}</li>)}</ul>
      <div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => openPrev(v)}>See the design</Button>{action(v)}</div></Card>)}</div>;
  return <><PageHeader title="Deployments" subtitle="Review, approve and deploy club websites. A deployed design appears only at the club's own link; the main website never changes." />
    <h2 className="mb-2">Club website links</h2><ClubLinks />
    <h2 className="mt-8 mb-2">Waiting for review</h2>
{q.loading ? <Skeleton /> : q.error ? <ErrorPanel error={q.error} onRetry={q.reload} /> : waiting.length ? cards(waiting, v => <><Button onClick={() => { setAct({ v, kind: 'approve' }); setNote(''); }}>Approve only</Button><Button variant="secondary" onClick={() => { setAct({ v, kind: 'changes' }); setNote(''); }}>Ask for changes</Button><Button variant="ghost" onClick={() => { setAct({ v, kind: 'reject' }); setNote(''); }}>Reject</Button></>) : <EmptyState title="Nothing to review" text="Submitted designs appear here before approval." />}
    <h2 className="mt-8 mb-2">Approved — ready to deploy</h2>{ready.length ? cards(ready, v => <Button onClick={() => { setAct({ v, kind: 'deploy' }); setNote(''); }}>Deploy approved design</Button>) : <p className="muted">Approved designs stay here until you deploy them.</p>}
    <h2 className="mt-8 mb-2">History</h2><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{(h.data || []).map(v => <Card key={v.id} className="space-y-1"><div className="flex justify-between gap-2"><p className="font-medium">{v.club_name || 'Default Club'} · Version {v.version_no}</p><StatusBadge status={v.status} /></div><p className="text-sm muted">{new Date(v.updated_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}</p>{v.note && <p className="text-sm">{v.note}</p>}{['archived', 'live'].includes(v.status) && <Button variant="ghost" onClick={() => setRb(v)}>Go back to this version</Button>}</Card>)}</div>
    <Drawer open={!!prev} onClose={() => setPrev(null)} title={prev ? `${prev.v.club_name} · Version ${prev.v.version_no}` : ''}>{prev && <div className="space-y-3"><p className="text-sm muted">Preview this published version with its site colors and layout.</p><DevicePreview compact defaultDevice="laptop"><SitePreview framed config={prev.config} clubId={prev.clubId} /></DevicePreview></div>}</Drawer>
    <ConfirmDialog open={!!act} danger={act?.kind === 'reject'} title={act ? { approve: 'Approve this design?', deploy: 'Deploy this approved design?', changes: 'Ask for changes', reject: 'Reject this design' }[act.kind] : ''} text={act?.kind === 'approve' ? 'Approval does not publish the site. Deployment is a separate action.' : act?.kind === 'deploy' ? 'This design goes live at the club website link. The main website does not change.' : 'The owner will see your reason.'} confirmLabel={act ? { approve: 'Approve only', deploy: 'Deploy now', changes: 'Send request', reject: 'Reject design' }[act.kind] : ''} cancelLabel="No, go back" loading={busy} onCancel={() => setAct(null)} onConfirm={run}><div className="mt-3"><FormField label={['changes', 'reject'].includes(act?.kind) ? 'Reason' : 'Note (optional)'} textarea value={note} onChange={e => setNote(e.target.value)} /></div></ConfirmDialog>
    <ConfirmDialog open={!!rb} title="Go back to this version?" text="It becomes the live design. Nothing is deleted, so you can move forward again." confirmLabel="Yes, go back" cancelLabel="No, keep current" onCancel={() => setRb(null)} onConfirm={async () => { try { const r = await api.post(`${B}/${rb.id}/rollback`); toast.ok(`Live design is now version ${r.version}.`); h.reload(); } catch (e) { toast.error(e.message); } setRb(null); }} /></>;
}
