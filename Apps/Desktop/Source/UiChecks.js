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
  async function wait(description, condition) {
    const end = performance.now() + 3000
    do {
      if (one('[role=status].text-status-live'))
        throw Error(one('[role=status].text-status-live').innerText)
      if (errors.length) throw Error(errors[0])
      const result = condition()
      if (result) return result
      await new Promise((resolve) => setTimeout(resolve, 40))
    } while (performance.now() < end)
    throw Error(description)
  }
  async function click(selector, text) {
    const button = await wait(selector + ' ' + (text ?? ''), () => {
      const el = text ? named(selector, text) : one(selector)
      return visible(el) && !el.disabled && el
    })
    button.click()
    // Browser input arrives in separate tasks. Allow Vue and the store refresh to settle.
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  async function close(text) {
    await click(dialog + ' button', text)
    await wait('close ' + text, () => !one(dialog))
  }
  async function editName(type, name, previous) {
    if (previous) {
      const row = await wait(previous, () => named('.list-row', previous))
      row.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 240,
          clientY: 240
        })
      )
      await click('[role="menuitem"] a', 'Rename')
    } else {
      await click(label('Add ' + type))
      if (type === 'Source') await click('[role="radio"]', 'Text')
    }
    const input = await wait(type, () => one(label(type + ' name')))
    input.value = name
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await click(dialog + ' button', previous ? 'Rename' : 'Add')
    await wait('created ' + name, () => one('.studio-grid').innerText.includes(name))
  }
  async function run() {
    await wait('studio panels', () => {
      const cards = all('.studio-grid .widget-card')
      return (
        cards.length === 4 &&
        cards.every(visible) &&
        visible(one('.studio-preview .aspect-video')) &&
        named('header button', 'Record')?.disabled === false
      )
    })
    await click(label('Settings'))
    const nav = dialog + ' nav button'
    await wait('settings pages', () => all(nav).length === 7)
    for (const page of ['General', 'Stream', 'Xbox', 'Output', 'Video', 'Hotkeys', 'Advanced']) {
      const previous = one(dialog + ' nav + div').firstElementChild
      await click(nav, page)
      await wait(
        page,
        () =>
          named(nav, page)?.classList.contains('list-row-active') &&
          one(dialog + ' nav + div').firstElementChild !== previous &&
          one(dialog + ' nav + div')?.innerText.trim()
      )
    }
    await close('Cancel')
    await click(label('Settings'))
    await close('OK')
    await wait('settings saved', () => localStorage.getItem('streamstudio.settings'))
    await click('header button', 'Go Live')
    await close('Cancel')
    await wait('both audio channels', () => all(label('Unmute')).length === 2)
    await click(label('Unmute'))
    await click(label('Mute'))
    await click('[aria-label^="Settings for "]')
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
    await click('#preview-tools button', 'Preview')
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
    await click('#preview-tools button', 'Stop')
    await wait('preview stopped', () => !one('#preview-canvas'))
    await click(label('Remove Source'))
    await wait('source removal', () => !one('.studio-sources').innerText.includes('Title check'))
    await click(label('Remove Scene'))
    await wait('scene removal', () => !one('.studio-scenes').innerText.includes('Studio check'))
  }
  const done = (failure) => window.__TAURI_INTERNALS__.invoke('ui_test_done', { failure })
  window.addEventListener('DOMContentLoaded', () =>
    run().then(
      () => done(null),
      (error) => done(String(error))
    )
  )
})()
