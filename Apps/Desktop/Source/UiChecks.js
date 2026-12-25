// Injected before Vue starts, only in the isolated debug WebView.
;(() => {
  const errors = []
  window.addEventListener('error', (event) => errors.push(event.message))
  window.addEventListener('unhandledrejection', (event) => errors.push(String(event.reason)))
  const all = (selector) => [...document.querySelectorAll(selector)]
  const one = (selector) => document.querySelector(selector)
  const dialog = '[role="dialog"]'
  const label = (name) => '[aria-label="' + name + '"]'
  const named = (selector, text) => all(selector).find((el) => el.textContent.trim() === text)
  const visible = (el) => el && el.clientWidth > 0 && el.clientHeight > 0
  async function wait(description, condition, timeout = 6000) {
    const end = performance.now() + timeout
    while (true) {
      if (one('[role=status].text-status-live'))
        throw Error(one('[role=status].text-status-live').innerText)
      if (errors.length) throw Error(errors[0])
      const result = await condition()
      if (result) return result
      // A suspended WebView may deliver its timer after the deadline.
      // Check the condition once on wake before reporting a timeout.
      if (performance.now() >= end) throw Error(description)
      // React to Vue updates even when WebKit throttles timers. Retain the
      // timer for native state and property changes without DOM mutations.
      await new Promise((resolve) => {
        const observer = new MutationObserver(finish)
        const timer = setTimeout(finish, 40)
        function finish() {
          clearTimeout(timer)
          observer.disconnect()
          resolve()
        }
        observer.observe(document.body, {
          attributes: true, childList: true, characterData: true, subtree: true
        })
      })
    }
  }
  async function click(selector, text) {
    const button = await wait(selector + ' ' + (text ?? ''), () => {
      return all(selector).find((el) => visible(el) && !el.disabled && (!text || el.textContent.trim() === text))
    })
    button.click()
    // Browser input arrives in separate tasks. Allow Vue and the store refresh to settle.
    await new Promise((resolve) => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = () => {
        port1.close()
        port2.close()
        resolve()
      }
      port2.postMessage(null)
    })
  }
  async function close(text) {
    await click(dialog + ' button', text)
    await wait('close ' + text, () => !one(dialog))
  }
  async function editName(type, name, previous, kind = 'Text') {
    if (previous) {
      const panel = type === 'Source' ? '.studio-sources' : '.studio-scenes'
      const row = await wait(previous, () => named(panel + ' .list-row', previous))
      row.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 240,
          clientY: 240
        })
      )
      // Scene and source menus both offer Rename and can overlap during transitions.
      const marker = type === 'Source' ? 'Copy sources' : 'Duplicate scene'
      const rename = await wait(type + ' rename command', () => {
        const menu = named('[role="menuitem"] a', marker)?.closest('[role="menubar"]')
        return Array.from(menu?.querySelectorAll('[role="menuitem"] a') ?? []).find(
          (entry) => visible(entry) && entry.textContent.trim() === 'Rename'
        )
      })
      rename.click()
    } else {
      await click(label('Add ' + type))
      if (type === 'Source') {
        await wait('six unavailable sources', () => all('[role="radio"]:disabled').length === 6)
        await click('[role="radio"]', kind)
      }
    }
    const input = await wait((previous ? 'rename ' : 'add ') + type + ' name field', () =>
      all(dialog + ' input' + label(type + ' name')).find(visible)
    )
    input.value = name
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await click(dialog + ' button', previous ? 'Rename' : 'Add')
    await wait('created ' + name, () => one('.studio-grid').innerText.includes(name))
  }
  async function outputs({ port, recordFirst, tls, outage, profile }) {
    const profiles = profile.length === 5
    await editName('Source', 'Test media', null, 'Media Source')
    await click(label('Browse'))
    await wait('fixture selection', () =>
      all(dialog + ' input').some((input) => input.value.endsWith('Fixture.mov'))
    )
    await close('OK')
    const header = 'header button'
    const pause = () => new Promise((resolve) => setTimeout(resolve, 1500))
    const ready = (text) => wait(text, () => named(header, text)?.disabled === false)
    await click(label('Settings'))
    await click(dialog + ' button', 'Custom')
    for (const [field, value] of [
      ['Server', (tls ? 'rtmps' : 'rtmp') + '://127.0.0.1:' + port + '/live'],
      ['Stream key', 'fixture']
    ]) {
      const input = await wait(field, () => one('input' + label(field)))
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    if (outage || profiles) {
      await click(dialog + ' nav button', 'Video')
      const [sw, sh, rw, rh, milliFps] = profile
      for (const [field, value] of [
        ['Stream resolution', outage ? '960x540' : sw + 'x' + sh],
        ['Recording resolution', outage ? '' : rw + 'x' + rh],
        ['FPS', outage ? '25' : String(milliFps / 1000)]
      ]) {
        const input = await wait(field, () => one('input' + label(field)))
        input.value = value
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
    }
    if (outage) {
      await click(dialog + ' nav button', 'Output')
      const folder = await wait('recording folder', () => one('input' + label('Recording folder')))
      folder.value = 'Test Clips'
      folder.dispatchEvent(new Event('input', { bubbles: true }))
      const retries = await wait('retry limit', () => one('input' + label('Maximum retries')))
      retries.focus()
      retries.value = '2'
      retries.blur()
    }
    if (tls || profiles) {
      await click(dialog + ' nav button', 'General')
      const animations = await wait('animation switch', () => one('input' + label('Animations')))
      if (animations.checked) animations.click()
      await wait('animations off', () => !animations.checked)
    }
    await close('OK')
    if (localStorage.getItem('streamstudio.settings').includes('fixture'))
      throw Error('Persisted stream key')
    async function record() {
      await click(header, 'Record')
      await ready('Stop Recording')
    }
    async function stream() {
      await click(header, 'Go Live')
      await click(dialog + ' button', 'Go Live (1)')
      await click(dialog + ' button', 'Go Live anyway')
      await wait('live status', () => named('.studio-preview footer span', 'LIVE'))
    }
    async function stopStream() {
      await click(header, 'Stop Streaming')
      await close('Cancel')
      await click(header, 'Stop Streaming')
      await close('Stop Streaming')
      await ready('Go Live')
    }
    async function stopRecord() {
      await click(header, 'Stop Recording')
      await ready('Record')
      await wait('saved file', () => one('.studio-preview p[title$=".mp4"]'))
    }
    await (recordFirst ? record() : stream())
    await pause()
    await (recordFirst ? stream() : record())
    if (tls) {
      await wait(
        'stream interruption',
        () => named('.studio-preview footer span', 'RECONNECTING'),
        9000
      )
      await ready('Stop Recording')
      if (outage) {
        await wait(
          'retry budget',
          () => one('#preview-tools').innerText.includes('Retry 2 / 2'),
          9000
        )
        await wait('retry failure', () => named('.studio-preview footer span', 'FAILED'), 9000)
        await ready('Go Live')
        await ready('Stop Recording')
        await wait('recording survives', () =>
          one('.studio-preview').innerText.includes('Recording continues.')
        )
        await stream()
      } else await wait('RTMPS recovery', () => named('.studio-preview footer span', 'LIVE'), 10000)
      await ready('Stop Recording')
      await pause()
    }
    await pause()
    if (profiles) await new Promise((resolve) => setTimeout(resolve, 3500))
    // The RTMPS recording must cover both receiver segments, including shutdown.
    const stopRecordingFirst = recordFirst && !tls
    await (stopRecordingFirst ? stopRecord() : stopStream())
    await pause()
    await ready(stopRecordingFirst ? 'Stop Streaming' : 'Stop Recording')
    await (stopRecordingFirst ? stopStream() : stopRecord())
    await wait('closed outputs', () => !one('#preview-canvas'))
    await click('.studio-sources .list-row', 'Test media')
    await wait('selected media', () => named('.studio-sources .list-row-active', 'Test media'))
    await click(label('Remove Source'))
    await wait('media removed', () => !named('.studio-sources .list-row', 'Test media'), 8000)
  }
  async function preferences(enable) {
    await click(label('Settings'))
    const nav = dialog + ' nav button'
    await click(nav, 'General')
    for (const name of ['Hotkeys in the background', 'Show tray icon', 'Confirm on exit']) {
      const input = await wait(name, () => one('input' + label(name)))
      input.click()
      await wait(name + ' toggle', () => input.checked === enable)
    }
    if (!enable) {
      await click(nav, 'Video')
      await wait('video settings ready', () => {
        const page = one('[data-settings-page="Video"]')
        return page && !page.style.opacity
      })
      await click(label('Preview scaling'))
      const fill = await wait('Fill option', () =>
        named('[role="option"]', 'Fill (cover the preview)')
      )
      fill.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      await wait('Fill selected', () => one(label('Preview scaling')).textContent.includes('Fill'))
    }
    await click(nav, 'Hotkeys')
    const field = await wait('shortcut field', () => one('[data-settings-page="Hotkeys"] input'))
    field.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: enable ? 'F8' : 'Delete',
        ctrlKey: true,
        shiftKey: true,
        metaKey: true,
        bubbles: true
      })
    )
    await wait('shortcut captured', () => field.value === (enable ? 'Ctrl+Shift+Meta+F8' : ''))
    await close('OK')
    await wait('desktop settings ' + enable, async () => {
      const states = await window.__TAURI_INTERNALS__.invoke('test_preferences')
      return states.every((value) => value === enable)
    })
  }
  async function checkProfileTransfer() {
    const scenesBefore = localStorage.getItem('streamstudio.scenes.v1')
    const savedBefore = localStorage.getItem('streamstudio.settings')
    await click(dialog + ' button', 'Export profile')
    await click(dialog + ' button', 'Import profile')
    await wait('profile preview', () => named(dialog + ' button', 'Import and reload'))
    const confirmation = named(dialog + ' button', 'Import and reload').closest(dialog)
    const display = confirmation.querySelector('select')
    if (!display || display.selectedOptions[0]?.textContent.trim() !== 'Choose display later')
      throw Error('Imported display must start unpaired')
    Array.from(confirmation.querySelectorAll('button'))
      .find((b) => b.textContent.trim() === 'Cancel')
      .click()
    await wait('cancelled profile import', () => all(dialog).length === 1)
    if (localStorage.getItem('streamstudio.scenes.v1') !== scenesBefore)
      throw Error('Device choices changed scenes on cancel')
    if (localStorage.getItem('streamstudio.settings') !== savedBefore)
      throw Error('Profile changed on cancel')

    // Exercise a legacy transfer through the isolated in-memory file dialog.
    const fixture = JSON.parse(await window.__TAURI_INTERNALS__.invoke('import_profile'))
    const scene = fixture.collection.scenes[0]
    scene.name = 'Imported devices'
    scene.display = 987654
    scene.layers.push({
      name: 'Old camera', kind: 'dshow_input', visible: false, locked: true, value: 'old-device'
    })
    await window.__TAURI_INTERNALS__.invoke('export_profile', { data: JSON.stringify(fixture) })
    await click(dialog + ' button', 'Import profile')
    await wait('unpaired camera', () => named(dialog + ' option', 'Choose camera later'))
    sessionStorage.setItem('checkImportedDevices', '1')
    await click(dialog + ' button', 'Import and reload')
    // Success is reported by the next page after Vue loads the new profile.
    await wait('expected profile reload', () => false)
  }
  async function run() {
    await wait('studio panels', () => {
      const cards = all('.studio-grid .widget-card')
      return (
        cards.length === 4 &&
        cards.every(visible) &&
        visible(one('.studio-preview .aspect-video[aria-busy="false"]')) &&
        named('header button', 'Record')?.disabled === false
      )
    })
    if (sessionStorage.getItem('checkImportedDevices')) {
      const scene = JSON.parse(localStorage.getItem('streamstudio.scenes.v1')).scenes[0]
      if (scene.name !== 'Imported devices' || scene.display !== null || !scene.requireDisplayChoice)
        throw Error('Imported display was not cleared')
      if (scene.layers.find((l) => l.name === 'Old camera')?.value !== '')
        throw Error('Imported camera was not cleared')
      await wait('imported scene loaded', () => named('.studio-scenes .list-row-active', scene.name))
    }
    if (window.uiOutputs.port) {
      await wait('muted inputs', () => all(label('Unmute')).length === 2)
      await editName('Scene', 'Output check')
      await wait('scene ready', () => !one(dialog))
      return outputs(window.uiOutputs)
    }
    await click(label('Settings'))
    const nav = dialog + ' nav button'
    await wait('settings pages', () => all(nav).length === 7)
    await click(nav, 'General')
    if (!sessionStorage.getItem('checkImportedDevices')) {
      await checkProfileTransfer()
      return
    }
    const pages = {
      General: 'Language',
      Stream: 'Destinations',
      Xbox: 'Xbox account',
      Output: 'Streaming',
      Video: 'Canvas',
      Hotkeys: 'Hotkeys',
      Advanced: 'Diagnostics'
    }
    for (const [page, heading] of Object.entries(pages)) {
      await click(nav, page)
      await wait(
        page,
        () =>
          named(nav, page)?.classList.contains('list-row-active') &&
          all('[data-settings-page="' + page + '"] h3').some(
            (title) =>
              title.textContent.trim() === heading &&
              !title.parentElement.parentElement.style.opacity
          )
      )
    }
    await close('Cancel')
    await click(label('Settings'))
    await close('OK')
    await wait('settings saved', () => localStorage.getItem('streamstudio.settings'))
    await preferences(true)
    await preferences(false)
    await click('header button', 'Go Live')
    await close('Cancel')
    await wait('both audio channels', () => all(label('Unmute')).length === 2)
    await click(label('Unmute'))
    await click(label('Mute'))
    await click(label('Settings for Microphone'))
    const device = await wait('microphone selector', () => one(label('Audio device')))
    if (device.getAttribute('aria-disabled') !== 'true') {
      device.click()
      // Scope the check to the microphone. Other listboxes can remain in the DOM.
      const options = () => {
        if (device.getAttribute('aria-expanded') !== 'true') return []
        const list = document.getElementById(device.getAttribute('aria-controls'))
        return list ? [...list.querySelectorAll('[role="option"]')] : []
      }
      const alternative = await wait('microphone choices', () => options()[1])
      // PrimeVue selects options on mouse-down before the focus change.
      const select = (option) =>
        option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      select(alternative)
      await wait('selected microphone', () => device.textContent.includes(alternative.textContent))
      await wait('microphone list closed', () => device.getAttribute('aria-expanded') === 'false')
      device.click()
      select(await wait('system default option', () => options()[0]))
      await wait('default microphone', () => device.textContent.includes('System default'))
    }
    await click(nav, 'Voice filters')
    await wait('audio filters', () => named(dialog + ' button', 'Recommended voice'))
    await close('Done')
    await editName('Scene', 'Test scene')
    await wait('scene dialog closed', () => !one(dialog))
    await editName('Scene', 'Studio check', 'Test scene')
    await wait(
      'active scene',
      () => named('.studio-scenes .list-row-active', 'Studio check') && !one(dialog)
    )
    async function sceneMenu(name, action) {
      const row = await wait(name, () => named('.studio-scenes .list-row', name))
      row.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 240,
          clientY: 240
        })
      )
      await click('[role="menuitem"] a', action)
    }
    await sceneMenu('Studio check', 'Duplicate scene')
    await wait('duplicate active', () =>
      named('.studio-scenes .list-row-active', 'Studio check copy')
    )
    await sceneMenu('Studio check copy', 'Undo edit')
    await wait('undo active', () => named('.studio-scenes .list-row-active', 'Studio check'))
    await editName('Source', 'Test caption')
    await close('OK')
    for (const action of ['Hide', 'Show', 'Lock', 'Unlock']) await click(label(action))
    await click(label('Source Properties'))
    await close('Cancel')
    await editName('Source', 'Title check', 'Test caption')
    await wait(
      'text-only preview',
      () =>
        !one(dialog) &&
        all('.studio-sources .list-row').length === 1 &&
        all(label('Unmute')).length === 2
    )
    const sourceRow = await wait('source copy', () =>
      named('.studio-sources .list-row', 'Title check')
    )
    for (const key of ['c', 'v'])
      sourceRow.dispatchEvent(new KeyboardEvent('keydown', { key, metaKey: true, bubbles: true }))
    await wait('copied source selected', () =>
      named('.studio-sources .list-row-active', 'Title check copy')
    )
    await click(label('Remove Source'))
    await wait('copy removed', () => all('.studio-sources .list-row').length === 1)
    await click('#preview-tools button', 'Preview')
    await wait('preview scaling', () => one('#preview-canvas.object-cover'))
    await click('#preview-tools button', 'Edit layout')
    const layer = await wait('layer selector', () => one('select' + label('Layer')))
    layer.value = 'Title check'
    layer.dispatchEvent(new Event('change'))
    const rotation = () => one('input[min="-180"]')
    const angle = await wait('rotation', rotation)
    angle.value = '15'
    angle.dispatchEvent(new Event('change'))
    await click('#preview-tools button', 'Done')
    await wait('editor closed', () => !rotation())
    await click('#preview-tools button', 'Edit layout')
    await wait('rotation retained', () => rotation()?.value === '15')
    const overlay = await wait('preview overlay', () => one(label('Edit preview')))
    await wait('rotated selection', () => overlay.querySelector('[style*="rotate(15deg)"]'))
    const savedLayer = () =>
      JSON.parse(localStorage.getItem('streamstudio.scenes.v1')).scenes.find((s) => s.isActive)
        .layers[0]
    const before = savedLayer().rect?.x ?? 64
    overlay.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true })
    )
    await wait('rotated layer nudge', () => savedLayer().rect?.x === before + 10)
    await click('#preview-tools button', 'Stop')
    await wait('preview stopped', () => !one('#preview-canvas'))

    await click(label('Remove Source'))
    await wait('source removal', () => !one('.studio-sources').innerText.includes('Title check'))
    await click(label('Remove Scene'))
    await wait('scene removal', () => !named('.studio-scenes .list-row', 'Studio check'), 8000)
  }
  const done = (failure) => window.__TAURI_INTERNALS__.invoke('ui_test_done', { failure })
  window.addEventListener('DOMContentLoaded', () =>
    run().then(
      () => done(null),
      (error) => done(String(error))
    )
  )
})()
