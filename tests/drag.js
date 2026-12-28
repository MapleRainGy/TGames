// Open /lahai-blocks/tests/drag.html on the local Vite server. No extra test dependencies.
// Keep test scores separate from any games played on the development server.
let saved = JSON.stringify({ highScore: 25, bestCombo: 1, totalLines: 7, soundEnabled: true })
Object.defineProperty(window, 'localStorage', { value: { getItem: () => saved, setItem: (_, data) => { saved = data } } })
await import('../src/main.tsx')

const find = (selector) => document.querySelector(selector)
const report = (message) => { find('#report').textContent += message + '\n' }
const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
const card = () => find('.piece-card')
const cell = i => find('[data-cell-index="' + i + '"]')
const indices = kind => [...document.querySelectorAll('.board-cell-' + kind)].map(el => +el.dataset.cellIndex)
const score = () => Number(find('.hud-item-primary strong').textContent.replaceAll(',', ''))
const check = (ok, message) => { if (!ok) throw new Error(message) }
// Observe DOM commits directly. Background tabs can pause animation frames for
// longer than a transient effect lives.
const until = (ready, message) => new Promise((resolve, reject) => {
  if (ready()) return resolve()
  const observer = new MutationObserver(() => {
    if (ready()) {
      observer.disconnect()
      clearTimeout(timeout)
      resolve()
    }
  })
  observer.observe(find('#root'), { subtree: true, childList: true, characterData: true, attributes: true })
  const timeout = setTimeout(() => { observer.disconnect(); reject(new Error(message)) }, 5000)
})
function expectCells(kind, expected) {
  const actual = indices(kind)
  check(String(actual) === String(expected), kind + ' expected ' + expected + ', got ' + actual)
}
function pointer(type, el, button, buttons, where = el, pointerType = 'mouse') {
  const rect = where.getBoundingClientRect()
  const touchOffset = pointerType === 'touch' && where !== el
    ? Math.min(100, Math.max(48, 1.1 * (cell(8).getBoundingClientRect().top - cell(0).getBoundingClientRect().top))) : 0
  return el.dispatchEvent(new PointerEvent(type, {
    clientX: rect.x + rect.width / 2, clientY: Math.min(innerHeight - 12, rect.y + rect.height / 2 + touchOffset),
    button, buttons, pointerType, pointerId: pointerType === 'touch' ? 8 : 1,
    bubbles: true, cancelable: true, isPrimary: true,
  }))
}
const menu = el => el.dispatchEvent(new MouseEvent('contextmenu', {button: 2, bubbles: true, cancelable: true}))
const isVertical = el => el.offsetHeight > el.offsetWidth
function right(el) {
  pointer('pointerdown', el, 2, 2)
  pointer('pointerup', el, 2, 0)
  check(!menu(el), '未拦截游戏区域的右键菜单')
}
function chord(i) {
  pointer('pointermove', card(), 2, 3, cell(i))
  pointer('pointermove', card(), 2, 1, cell(i))
}
const move = (i, type) => pointer('pointermove', card(), -1, 1, cell(i), type)
const drop = (i, type) => pointer('pointerup', card(), 0, 0, cell(i), type)
async function drag(i, type = 'mouse') {
  pointer('pointerdown', card(), 0, 1, card(), type)
  move(i, type)
  await frame()
}
async function run() {
  await frame()
  Math.random = () => .25 // 3 + 3 + 2
  find('.hero-start').click()
  await frame()
  check(find('.stage-pill').textContent === '热身 · 1/6', '难度阶段总数或初始阶段错误')
  check(find('.stage-track').getAttribute('aria-valuenow') === '0', '初始难度进度错误')
  check(document.querySelectorAll('.piece-card .bomb-normal').length === 1, '首组炸弹数量有误')
  find('[aria-label="关闭音效"]').click()
  await frame()
  check(find('[aria-label="打开音效"]') && !JSON.parse(saved).soundEnabled, '静音未保存')
  const colors = [...document.querySelectorAll('.piece-card .piece-shape')].map(shape => shape.style.getPropertyValue('--tile-color'))
  check(new Set(colors).size === 3, '同轮颜色重复')
  check(find('.hud-best strong').textContent === '25', '旧存档未读入')
  check(getComputedStyle(find('.board-grid')).gap === '2px' && getComputedStyle(find('.piece-shape')).gap === '2px', '格距不一致')
  check(find('.piece-dock').getBoundingClientRect().bottom <= innerHeight + 1, '待选区超出首屏')
  check(document.documentElement.scrollWidth <= innerWidth, '页面横向溢出')
  check([...document.querySelectorAll('.piece-shape .tile-face')].every(el => getComputedStyle(el).backgroundImage.includes('gradient')), '色块明暗缺失')
  report('通过 · 布局、同轮配色、格距、旧存档和静音设置')
  check(menu(find('.game-topbar')), '不应拦截标题栏右键菜单')
  right(card())
  await frame()
  const shape = () => card().querySelector('.piece-shape')
  check(isVertical(shape()) && card().ariaPressed === 'true', '候选右键未选中并转向')
  right(cell(27))
  await frame()
  check(!isVertical(shape()), '棋盘右键没有同步转向')
  find('.rotate-button').click()
  await frame()
  check(isVertical(shape()), '旋转按钮未生效')
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }))
  await frame()
  check(!isVertical(shape()), 'R 键未生效')
  report('通过 · 右键选择、棋盘旋转、旋转按钮和 R 键')

  await drag(27)
  expectCells('preview-valid', [26,27,28])
  pointer('pointermove', card(), 2, 3, cell(27))
  pointer('pointermove', card(), -1, 3, cell(27))
  await frame()
  expectCells('preview-valid', [19,27,35])
  const tiles = [...document.querySelectorAll('.drag-ghost .piece-shape-cell-filled')]
  check(tiles.length === 3 && tiles.every((tile, i) => {
    const a = tile.getBoundingClientRect(), b = cell(19 + i*8).getBoundingClientRect()
    return ['x','y','width','height'].every(k => Math.abs(a[k]-b[k]) < 1)
  }), '拖动层与棋盘格有偏差')
  pointer('pointermove', card(), 2, 1, cell(27))
  await frame()
  expectCells('filled', [])
  move(63)
  await frame()
  expectCells('preview-valid', [47,55,63])
  drop(63)
  await frame()
  expectCells('filled', [47,55,63])
  check(JSON.parse(saved).highScore === 30 && find('.record-flash'), '不消线时未刷新纪录')
  const firstRecord = find('.record-flash')
  check(cell(47).style.getPropertyValue('--tile-color') === colors[0], '旋转或落地后变色')
  check(find('.place-points').textContent === '+30', '未显示落子得分')
  report('通过 · 连续旋转、右下落位、尺寸、即时得分和破纪录')

  await drag(54)
  expectCells('preview-invalid', [53,54,55])
  chord(54)
  await frame()
  expectCells('preview-valid', [46,54,62])
  chord(54)
  drop(54)
  const returning = shape().getAnimations().length > 0
  await frame()
  expectCells('filled', [47,55,63])
  check(document.querySelectorAll('.piece-card').length === 2 && JSON.parse(saved).highScore === 30, '非法落点消耗了方块或加分')
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    check(returning, '非法落点没有弹回')
  }
  await drag(37)
  pointer('pointermove', card(), 2, 3, cell(37))
  // When primary pointerdown was cancelled there need not be a compatibility mouseup.
  pointer('pointermove', card(), 0, 2, cell(37))
  await frame()
  expectCells('filled', [29,37,45,47,55,63])
  pointer('pointerup', cell(37), 2, 0)
  await frame()
  check(!find('.drag-ghost') && document.querySelectorAll('.piece-card').length === 1, '先松左键没有正确结束')
  report('通过 · 占用检测、旋转后立即落下、先松左键只放一次')

  await drag(9)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  drop(9)
  await frame()
  check(!find('.drag-ghost') && !find('.board-cell-preview-valid'), '取消后仍有预览')
  await drag(9, 'touch')
  expectCells('preview-valid', [9,10])
  check(Math.abs(find('.drag-ghost').getBoundingClientRect().top - cell(9).getBoundingClientRect().top) < 1, '触屏预览偏移不一致')
  drop(9, 'touch')
  await frame()
  expectCells('filled', [9,10,29,37,45,47,55,63])
  check(find('.record-flash') === firstRecord, '连续刷新纪录时重复庆祝')
  await until(() => score() === 80, '分数未滚动到落子总分')
  check(JSON.parse(saved).highScore === 80, '高分未同步')
  report('通过 · 取消拖动、模拟触控落位')

  Math.random = () => .04 // 2 + 2 + 4
  find('[aria-label="重新开始"]').click()
  await frame()
  for (const i of [0, 2]) {
    await drag(i)
    drop(i)
    await frame()
  }
  await drag(5)
  expectCells('line-preview', [0,1,2,3,4,5,6,7])
  expectCells('blast-preview', [0,1,8,9])
  chord(5)
  await frame()
  expectCells('line-preview', [])
  expectCells('blast-preview', [])
  chord(5); chord(5); chord(5)
  await frame()
  expectCells('line-preview', [0,1,2,3,4,5,6,7])
  move(3)
  await frame()
  expectCells('line-preview', [])
  move(5)
  const blast = until(() => find('.fx-board .fx-charge'), '缺少爆炸演出')
  drop(5)
  await blast
  expectCells('line-preview', [])
  check(find('.fx-points').textContent.includes('完美全清') && find('.fx-clear-bonus').textContent.includes('1200'), '缺少全清提示')
  check(JSON.parse(saved).highScore === 1580 && score() < 1580, '动画播放时未及时存档或未滚动得分')
  expectCells('filled', [])
  check(find('.fx-beam') && find('.fx-blast-points').textContent.includes('+100'), '缺少扫光或爆炸加分')
  const anchor = find('.fx-charge').getBoundingClientRect(), origin = cell(0).getBoundingClientRect()
  check(['width','height','left','top'].every(k => Math.abs(anchor[k] - origin[k]) < 1), '爆炸中心偏离格子')
  pointer('pointerdown', card(), 0, 1)
  move(0)
  chord(0)
  drop(0)
  await until(() => indices('filled').length > 0, '动画中无法落子')
  expectCells('filled', [0,8])
  check(find('.fx-board'), '上一手演出未继续')
  await until(() => !find('.fx-board'), '特效未清理')
  expectCells('filled', [0,8])
  await until(() => score() === 1600, '引爆和落子分数未滚动完成')
  check(JSON.parse(saved).highScore === 1600, '引爆最高分错误')
  report('通过 · 行列与爆炸预览、动画中旋转并复用已清格、最高分')

  Math.random = () => .68 // fill two rows and columns around a 2x2 opening
  find('[aria-label="重新开始"]').click()
  await frame()
  for (const i of [0,2,4,22,38,54]) {
    await drag(i)
    drop(i)
    await frame()
  }
  await drag(6)
  expectCells('line-preview', [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,22,23,30,31,38,39,46,47,54,55,62,63])
  const flash = until(() => find('.fx-tier-4'), '没有四线演出')
  drop(6)
  await flash
  expectCells('filled', [])
  check(JSON.parse(saved).highScore === 3130, '交叉消除计分错误')
  check(find('.fx-tier-4') && find('.bomb-pill-ready'), '四线消除反馈或升级提示缺失')
  Math.random = () => .98 // next batch contains an asymmetric L
  for (const i of [0,2]) {
    await drag(i)
    drop(i)
    await frame()
  }
  await drag(35)
  check(find('.piece-card .bomb-star'), '第九块后未得到星形炸弹')
  expectCells('preview-valid', [27,35,43,44])
  chord(35)
  await frame()
  expectCells('preview-valid', [34,35,36,42])
  drop(35)
  await frame()
  expectCells('filled', [0,1,2,3,8,9,10,11,34,35,36,42])
  await until(() => !find('.fx-board'), '四消未结束')
  await until(() => score() === 3250, '四消和连续落子得分错误')
  report('通过 · 同时预亮及消除两行两列、星形升级、进阶 L 形顺时针旋转')
  Math.random = () => .04
  find('[aria-label="重新开始"]').click()
  await frame()
  for (const i of [0,2,5]) {
    card().click()
    cell(i).click()
    if (i < 5) await frame()
  }
  await until(() => find('.fx-charge'), '点击放置没有触发爆炸')
  find('[aria-label="重新开始"]').click()
  await frame()
  await new Promise(resolve => setTimeout(resolve, 1150))
  check(!find('.fx-board') && find('.hud-item-primary strong').textContent === '0' && JSON.parse(saved).highScore === 3250,
    '上一局的动画或分数影响了新局')
  report('通过 · 中途重新开始清理延迟加分，保留最高分')
  await drag(56, 'touch')
  expectCells('preview-valid', [56,57])
  drop(56, 'touch')
  await frame()
  expectCells('filled', [56,57])
  report('通过 · 手指不越过屏幕底边即可放入最后一行')
  report('全部通过')
}
const originalRandom = Math.random
run().catch(error => report('失败 · ' + error.message)).finally(() => { Math.random = originalRandom })
