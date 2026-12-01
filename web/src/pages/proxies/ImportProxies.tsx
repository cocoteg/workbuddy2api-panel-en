// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 批量导入代理：粘贴或上传 txt，一行一个（认常见写法，行尾可以跟名字），选导入到哪个池、没写协议的行按
// http 还是 socks5、这批的到期时间；先预览（认不出的行、和已有的重复的行标出来、不导入），再确认导入。
// 导入后网关马上测连通和出口 IP，测不通的照样导入、标「不可用」，代理表上可以一键删掉。
import { useState } from 'react'
import { Alert, Button, Description, Label, ListBox, Modal, Radio, RadioGroup, Select, TextArea, TextField, toast } from '@heroui/react'
import { post } from '../../lib/api'
import { toastError } from '../../lib/hooks'
import { defaultForLabels, lineCounts, lineResult } from '../../lib/proxies'
import type { ProxyImportResp, ProxyLine, ProxyPool } from '../../lib/types'
import { ExpiryField } from '../../components/ExpiryField'
import { BusyButton } from '../../components/Feedback'
import { FileDropZone } from '../../components/FileDropZone'

const PLACEHOLDER = `One per line; a name can follow after a space, lines starting with # are skipped. Accepted formats:
socks5://user:password@203.0.113.10:1080 Hong Kong 1
203.0.113.11:8080
203.0.113.12:8080:user:password
user:password@203.0.113.13:8080
user:password:203.0.113.14:8080`

export function ImportProxies({ open, pools, onClose, onDone }: { open: boolean; pools: ProxyPool[]; onClose: () => void; onDone: () => void }) {
  return (
    <Modal.Backdrop isOpen={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <Modal.Container size="lg" scroll="inside" placement="auto">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>Import proxies</Modal.Heading>
          </Modal.Header>
          {/* 每次打开都从头填：关闭时卸载内容 */}
          {open && <ImportBody pools={pools} onClose={onClose} onDone={onDone} />}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

function ImportBody({ pools, onClose, onDone }: { pools: ProxyPool[]; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState('')
  const [scheme, setScheme] = useState('http')
  const [pool, setPool] = useState(pools[0]?.id ?? '')
  const [expires, setExpires] = useState<number | null>(null)
  const [lines, setLines] = useState<ProxyLine[] | null>(null)
  const [busy, setBusy] = useState(false)
  const counts = lines ? lineCounts(lines) : null

  // 改了文本或协议，之前的预览就不作数了
  const edit = (t: string) => {
    setText(t)
    setLines(null)
  }
  const onFile = async (f: File) => {
    try {
      const t = await f.text()
      edit(text.trim() ? text.replace(/\n*$/, '\n') + t : t)
    } catch (e) {
      toastError(e, 'Cannot read file: ')
    }
  }
  const preview = async () => {
    setBusy(true)
    try {
      const r = await post<{ lines: ProxyLine[] | null }>('proxies/preview', { text, scheme })
      setLines(r.lines || [])
    } catch (e) {
      toastError(e, 'Preview failed: ')
    } finally {
      setBusy(false)
    }
  }
  const doImport = async () => {
    setBusy(true)
    try {
      const r = await post<ProxyImportResp>('proxies/import', { text, scheme, pool, expires_at: expires == null ? null : new Date(expires).toISOString() })
      const n = r.added?.length ?? 0
      toast.success(`Imported ${n} proxies`, { description: 'Testing connectivity and exit IP; unreachable ones are still imported and marked "Unavailable", and can be deleted from the proxy table in one click.', timeout: 6000 })
      onDone()
      onClose()
    } catch (e) {
      toastError(e, 'Import failed: ')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Modal.Body className="flex flex-col gap-4">
        <TextField value={text} onChange={edit}>
          <Label>Proxies</Label>
          <TextArea rows={7} placeholder={PLACEHOLDER} className="font-mono text-xs" spellCheck={false} />
          <Description>You can also upload a txt file (appended after the text above). Files exported by the gateway can be imported back as-is.</Description>
        </TextField>
        <FileDropZone
          accept=".txt,text/plain"
          title="Drop a txt proxy file here"
          hint="Read and appended to the text box above; gateway export files can be imported back as-is"
          buttonLabel="Choose a txt file"
          busy={busy}
          onFile={onFile}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Select value={pool} onChange={(k) => k != null && setPool(String(k))}>
            <Label>Import into pool</Label>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                {pools.map((p) => (
                  <ListBox.Item key={p.id} id={p.id} textValue={p.name}>
                    {[p.name, ...defaultForLabels(p)].join(' · ')}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
            <Description>Accounts waiting for a proxy in the pool are filled in right after import.</Description>
          </Select>
          {/* HeroUI 的横排把标题、选项、说明排在同一行里折行，半栏宽时选项会错开；改成标题单独一行，选项那行和左边的下拉框一样高 */}
          <RadioGroup value={scheme} onChange={(v) => { setScheme(v); setLines(null) }} orientation="horizontal" className="flex-col flex-nowrap gap-1">
            <Label>Lines without a scheme use</Label>
            <div className="flex min-h-9 flex-wrap items-center gap-x-6 gap-y-2">
              <Radio value="http"><Radio.Content><Radio.Control><Radio.Indicator /></Radio.Control>HTTP</Radio.Content></Radio>
              <Radio value="socks5"><Radio.Content><Radio.Control><Radio.Indicator /></Radio.Control>SOCKS5</Radio.Content></Radio>
            </div>
            <Description>Lines that already specify http:// or socks5:// are used as written.</Description>
          </RadioGroup>
        </div>

        <ExpiryField
          value={expires}
          onChange={setExpires}
          description="Set for the whole batch; each proxy can be changed later. Warns a few days before expiry and treats expired proxies as unavailable; leave unset to ignore expiry."
          pastWarning="This time has passed; after import, this batch will be treated as expired right away."
          presets={[30, 90, 365]}
        />

        {lines && counts && (
          <div className="flex flex-col gap-2">
            <Alert status={counts.ok ? (counts.error || counts.duplicate ? 'warning' : 'success') : 'danger'}>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>
                  {lines.length === 0 ? 'No lines recognized' : `Can import ${counts.ok}`}
                  {counts.error > 0 && `, ${counts.error} lines unrecognized`}
                  {counts.duplicate > 0 && `, ${counts.duplicate} lines duplicated`}
                </Alert.Title>
                {(counts.error > 0 || counts.duplicate > 0) && <Alert.Description>Unrecognized and duplicate lines are not imported.</Alert.Description>}
              </Alert.Content>
            </Alert>
            {lines.length > 0 && (
              <div className="max-h-64 divide-y divide-separator overflow-y-auto overscroll-contain rounded-xl bg-surface-secondary px-3">
                {lines.map((l) => {
                  const r = lineResult(l)
                  return (
                    <div key={l.no} className="flex flex-col gap-0.5 py-1.5 text-xs sm:flex-row sm:items-baseline sm:gap-3">
                      <span className="w-12 shrink-0 text-muted tabular-nums">Line {l.no}</span>
                      <span className="min-w-0 flex-1 break-all font-mono">{l.url || l.text}</span>
                      {r.ok && l.name && <span className="shrink-0 text-muted">{l.name}</span>}
                      <span className={`shrink-0 ${r.ok ? 'text-success' : l.error ? 'text-danger' : 'text-warning'}`}>{r.text}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="tertiary" onPress={onClose}>Cancel</Button>
        {counts && counts.ok > 0 ? (
          <BusyButton busy={busy} isDisabled={!pool} onPress={() => void doImport()}>Import {counts.ok}</BusyButton>
        ) : (
          <BusyButton busy={busy} variant={lines ? 'secondary' : 'primary'} isDisabled={!text.trim()} onPress={() => void preview()}>{lines ? 'Preview again' : 'Preview'}</BusyButton>
        )}
      </Modal.Footer>
    </>
  )
}
