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
  if (kind === 'preview-valid') {
    const rims = [...document.querySelectorAll('.drop-outline')].map(el => +el.parentElement.dataset.cellIndex)
    check(String(rims) === String(expected), '落点边线与实际目标格不一致')
  }
}
function at(i, columns = 0, rows = 0) {
  const rect = cell(i).getBoundingClientRect()
  const a = cell(0).getBoundingClientRect(), b = cell(63).getBoundingClientRect()
  return {
    x: rect.left + rect.width / 2 + columns * (b.left - a.left) / 7,
    y: rect.top + rect.height / 2 + rows * (b.top - a.top) / 7,
  }
}
const point = i => typeof i === 'number' ? at(i) : i
function pointer(type, el, button, buttons, where = el, pointerType = 'mouse') {
  const rect = where instanceof Element ? where.getBoundingClientRect() : where
  const touchOffset = pointerType === 'touch' && where !== el
    ? Math.min(innerHeight - 12 - at(63).y, 100, Math.max(48, 1.1 * (at(8).y - at(0).y))) : 0
  return el.dispatchEvent(new PointerEvent(type, {
    clientX: rect.x + (rect.width ?? 0) / 2, clientY: Math.min(innerHeight - 12, rect.y + (rect.height ?? 0) / 2 + touchOffset),
    button, buttons, pointerType, pointerId: pointerType === 'touch' ? 8 : 1,
    bubbles: true, cancelable: true, isPrimary: true,
  }))
}
const menu = el => el.dispatchEvent(new MouseEvent('contextmenu', {button: 2, bubbles: true, cancelable: true}))
const pressKey = key => window.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }))
function tapCell(i, type = 'mouse') {
  const target = cell(i)
  // Synthetic pointer events don't run the browser's default button focus action.
  if (pointer('pointerdown', target, 0, 1, target, type)) target.focus({ preventScroll: true })
  pointer('pointerup', target, 0, 0, target, type)
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
}
const isVertical = el => el.offsetHeight > el.offsetWidth
function right(el) {
  pointer('pointerdown', el, 2, 2)
  pointer('pointerup', el, 2, 0)
  check(!menu(el), '未拦截游戏区域的右键菜单')
}
function chord(i) {
  pointer('pointermove', card(), 2, 3, point(i))
  pointer('pointermove', card(), 2, 1, point(i))
}
const move = (i, type) => pointer('pointermove', card(), -1, 1, point(i), type)
const drop = (i, type) => pointer('pointerup', card(), 0, 0, point(i), type)
async function drag(i, type = 'mouse') {
  pointer('pointerdown', card(), 0, 1, card(), type)
  move(i, type)
  await frame()
}

function expectFloatingAt(pos) {
  const rect = find('.drag-ghost').getBoundingClientRect()
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
  check(Math.abs(x - pos.x) < .1 && Math.abs(y - pos.y) < .1,
    '拖动层未精确跟随指针，预期 ' + [pos.x, pos.y] + '，实际 ' + [x, y])
}

function checkOutline(i) {
  const target = cell(i)
  const rim = target.querySelector('.drop-outline')
  const ghost = find('.drag-ghost')
  const box = target.getBoundingClientRect(), outline = rim.getBoundingClientRect()
  check(['x', 'y', 'width', 'height'].every(key => Math.abs(outline[key] - box[key]) < .1),
    '预选框未贴合目标格 ' + i)
  const layers = [ghost, find('.fx-board'), rim].filter(Boolean)
  check(layers.every(el => getComputedStyle(el).pointerEvents === 'none'), '拖动浮层、消除特效或预选框拦截了鼠标')
  // Hit-test the actual paint order, including the ancestors' stacking contexts.
  for (const layer of layers) layer.style.pointerEvents = 'auto'
  try {
    const stack = document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      .filter(el => layers.includes(el))
    check(layers.every((el, index) => stack[index] === el), '拖动浮层应在最上方，预选框应在浮层和消除特效下方')
  } finally {
    for (const layer of layers) layer.style.removeProperty('pointer-events')
  }
  check(getComputedStyle(rim).boxShadow !== 'none', '落点缺少边线')
  const style = getComputedStyle(ghost)
  check(style.opacity === '1' && style.filter.includes('drop-shadow('), '拖动方块应保持不透明且带悬空投影')
}

async function checkMotion() {
  const ghost = find('.drag-ghost'), grid = find('.board-grid')
  const start = at(27), end = { x: start.x + 6.25, y: start.y - 4.5 }
  const next = at(27, .54, 0)
  const transform = ghost.style.transform
  let writes = 0, mutations = 0, reads = 0
  const layerObserver = new MutationObserver(records => { writes += records.length })
  const gridObserver = new MutationObserver(records => { mutations += records.length })
  layerObserver.observe(ghost, { attributes: true, attributeFilter: ['style'] })
  gridObserver.observe(grid, { attributes: true, subtree: true, childList: true })
  const read = Element.prototype.getBoundingClientRect
  Element.prototype.getBoundingClientRect = function () {
    if (grid.contains(this)) reads++
    return read.call(this)
  }
  try {
    for (let i = 1; i <= 50; i++) move({ x: start.x + 6.25 * i / 50, y: start.y - 4.5 * i / 50 })
    check(ghost.style.transform === transform, '同一帧内提前写入浮层位置')
    await frame()
    expectFloatingAt(end)
    expectCells('preview-valid', [26,27,28])
    check(writes === 1 && mutations === 0, '高频移动未合并或同格内重复刷新预览')
    move(next)
    await frame()
    expectFloatingAt(next)
    expectCells('preview-valid', [27,28,29])
    check(reads === 0 && mutations > 0, '跨格刷新时重复测量棋盘或没有更新落点')
    move(start)
    await frame()
  } finally {
    Element.prototype.getBoundingClientRect = read
    layerObserver.disconnect()
    gridObserver.disconnect()
  }
  const step = at(28).x - start.x
  grid.style.transform = 'translateX(' + step + 'px)'
  window.dispatchEvent(new Event('resize'))
  await frame()
  expectFloatingAt(start)
  expectCells('preview-valid', [25,26,27])
  grid.style.removeProperty('transform')
  window.dispatchEvent(new Event('resize'))
  await frame()
  expectCells('preview-valid', [26,27,28])
}
async function run() {
  await until(() => find('.hero-start'), '首页没有挂载')
  await frame()
  const heading = find('.hero-copy h1')
  const titleStyle = getComputedStyle(heading)
  check([heading, find('.landing-nav .brand-copy strong'), find('.landing-footer span')]
    .every(el => el.textContent === 'Crush Block'), '首页游戏名称不一致')
  check(parseFloat(titleStyle.lineHeight) >= parseFloat(titleStyle.fontSize)
    && heading.scrollWidth <= heading.clientWidth + 1
    && getComputedStyle(heading.querySelector('span')).color !== 'rgba(0, 0, 0, 0)', '首页标题可能被裁切或不可见')
  check(document.documentElement.scrollHeight <= innerHeight + 1 &&
    document.documentElement.scrollWidth <= innerWidth, '首页超出视口')
  const hasTile = el => {
    const style = getComputedStyle(el)
    return style.backgroundImage.includes('tile-') && Math.abs(parseFloat(style.backgroundSize) - 12800 / 122) < .01
  }
  const demo = [...document.querySelectorAll('.demo-cell .tile-face')]
  check(demo.every(hasTile) && new Set(demo.map(el => getComputedStyle(el).backgroundImage)).size === 6, '演示棋盘缺少六色砖面')
  check(find('.demo-floating-piece .bomb-star')?.src.includes('bomb-star'), '首页炸弹未使用贴图')
  Math.random = () => .25 // 3 + 3 + 2
  find('.hero-start').click()
  await frame()
  check(find('.game-topbar .brand-copy strong').textContent === 'Crush Block', '游戏内名称不一致')
  report('通过 · 首页和游戏内名称、标题显示')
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
  check([...document.querySelectorAll('.piece-shape .tile-face')].every(hasTile), '待选区砖面图片或透明边裁切错误')
  check(document.documentElement.scrollHeight <= innerHeight + 1, '页面纵向溢出')
  check(!document.querySelector('.stage-check.reached'), '初始阶段不应达标')
  check([...document.querySelectorAll('.badge')].every(el => {
    const r = el.getBoundingClientRect()
    return innerWidth <= 900 ? !r.width : r.right <= innerWidth
  }), '窄屏贴纸未隐藏或宽屏贴纸越界')
  const bomb = find('.piece-card .bomb-normal')
  check(bomb.src.includes('bomb-normal') && bomb.offsetWidth === bomb.parentElement.offsetWidth, '待选区炸弹被二次缩小')
  await Promise.all([...document.images].map(img => img.decode()))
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
  pressKey('r')
  await frame()
  check(!isVertical(shape()), 'R 键未生效')
  report('通过 · 右键选择、棋盘旋转、旋转按钮和 R 键')

  await drag(27)
  expectCells('preview-valid', [26,27,28])
  checkOutline(27)
  check(hasTile(find('.drag-ghost .tile-face')), '拖动浮层没有裁掉透明边')
  check(getComputedStyle(shape()).visibility === 'hidden', '拖起后原槽仍显示方块')
  check(find('.drag-ghost').textContent === '' && !find('.drag-ghost-label'), '浮层带有多余文字')
  check(getComputedStyle(cell(27)).getPropertyValue('--preview-color') === colors[0], '预览轮廓颜色错误')
  await checkMotion()
  report('通过 · 像素跟随、帧内合并、同格不重绘、跨格免测量、窗口变化重测')
  pointer('pointermove', card(), 2, 3, cell(27))
  pointer('pointermove', card(), -1, 3, cell(27))
  await frame()
  expectCells('preview-valid', [19,27,35])
  checkOutline(19)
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
  expectCells('preview-valid', [])
  expectFloatingAt(at(63))
  move(55)
  await frame()
  expectCells('preview-valid', [47,55,63])
  drop(55)
  await frame()
  expectCells('filled', [47,55,63])
  check(JSON.parse(saved).highScore === 30 && find('.record-flash'), '不消线时未刷新纪录')
  const firstRecord = find('.record-flash')
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    check(getComputedStyle(firstRecord).animationName === 'celebrate' &&
      getComputedStyle(find('.hud-item-primary strong')).animationName === 'record-pop', '破纪录缺少角标和数字联动')
  }
  check(find('[data-tile-index="47"]').style.getPropertyValue('--tile-color') === colors[0], '旋转或落地后变色')
  check(hasTile(find('[data-tile-index="47"]')) && firstRecord.textContent === 'New!', '落地贴图或破纪录角标错误')
  check(find('.place-points').textContent === '+30', '未显示落子得分')
  report('通过 · 连续旋转、右下落位、尺寸、即时得分和破纪录')

  await drag(54)
  expectCells('preview-valid', [])
  expectCells('preview-invalid', [])
  check(!find('.drag-ghost-invalid, .drag-ghost-label'), '占用时仍有红色状态或标签')
  check(find('.drag-ghost .piece-shape').style.getPropertyValue('--tile-color') === colors[1], '碰撞后浮层变色')
  chord(54)
  await frame()
  expectCells('preview-valid', [46,54,62])
  chord(54)
  drop(54)
  const returning = shape().getAnimations().length > 0
  await frame()
  expectCells('filled', [47,55,63])
  check(getComputedStyle(shape()).visibility === 'visible', '退回后候选仍隐藏')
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
  move(19)
  pressKey('Escape')
  drop(9)
  await frame()
  check(!find('.drag-ghost') && !find('.board-cell-preview-valid'), '取消后仍有预览')
  await drag(at(14,.5))
  expectCells('preview-valid', [14,15])
  const outside = at(15,.15)
  move(outside)
  drop(outside)
  await frame()
  expectCells('filled', [29,37,45,47,55,63])
  expectCells('preview-valid', [])
  check(!find('.drag-ghost') && card(), '越界松手误放或留下浮层')
  report('通过 · 帧内取消、合法位置快速越界松手不误放')
  await drag(at(9,.5), 'touch')
  expectCells('preview-valid', [9,10])
  checkOutline(9)
  check(Math.abs(find('.drag-ghost').getBoundingClientRect().top - cell(9).getBoundingClientRect().top) < 1, '触屏预览偏移不一致')
  drop(at(9,.5), 'touch')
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
    await drag(at(i,.5))
    expectCells('preview-valid', [i,i+1])
    drop(at(i,.5))
    await frame()
  }
  await drag(at(5,.5))
  expectCells('preview-valid', [4,5,6,7])
  expectCells('line-preview', [0,1,2,3,4,5,6,7])
  expectCells('blast-preview', [0,1,8,9])
  checkOutline(5)
  const lit = [...document.querySelectorAll('.tile-lit')]
  check(lit.length === 4 && lit.every(el => hasTile(el) && getComputedStyle(el).filter.includes('brightness(1.42)')), '预消除没有原色提亮')
  move(at(6,.13))
  await frame()
  expectCells('preview-valid', [])
  expectCells('line-preview', [])
  expectCells('blast-preview', [])
  expectFloatingAt(at(6,.13))
  chord(at(5,.5))
  await frame()
  expectCells('line-preview', [])
  expectCells('blast-preview', [])
  chord(at(5,.5)); chord(at(5,.5)); chord(at(5,.5))
  await frame()
  expectCells('line-preview', [0,1,2,3,4,5,6,7])
  move(3)
  await frame()
  expectCells('line-preview', [])
  move(at(5,.5))
  const blast = until(() => find('.fx-board .fx-charge'), '缺少爆炸演出')
  drop(at(5,.5))
  await blast
  expectCells('line-preview', [])
  check(find('.fx-banner').textContent.includes('完美全清 +1200') && find('.fx-banner img').src.includes('mascot-cheer'), '缺少全清横幅')
  check(find('.hud .praise')?.textContent === 'Great!' && find('.combo-flash'), '缺少左侧能量槽与好评')
  check(!find('.tile-lit'), '落地后残留预亮')
  check(JSON.parse(saved).highScore === 1580 && score() < 1580, '动画播放时未及时存档或未滚动得分')
  expectCells('filled', [])
  check(find('.fx-beam') && find('.fx-points').textContent === '+300', '消线与爆炸分数没有正确合计')
  check(find('.fx-charge img')?.src.includes('bomb-normal'), '未加载引爆图标')
  const praise = find('.praise').getBoundingClientRect()
  const value = find('.hud-item-primary strong').getBoundingClientRect()
  check(praise.bottom <= value.top + 1 || praise.top >= value.bottom - 1, '好评遮住当前分数')
  const anchor = find('.fx-charge').getBoundingClientRect(), origin = cell(0).getBoundingClientRect()
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    check(!anchor.width && !anchor.height, '减少动态效果时仍在显示爆炸')
  } else {
    const paint = find('.board-paint').getBoundingClientRect(), grid = find('.board-grid').getBoundingClientRect()
    check(Math.abs(anchor.width - origin.width) < 1 && Math.abs(anchor.height - origin.height) < 1 &&
      Math.abs((anchor.x - paint.x) - (origin.x - grid.x)) < 1 &&
      Math.abs((anchor.y - paint.y) - (origin.y - grid.y)) < 1, '爆炸中心偏离格子')
  }
  await drag(at(0,.5))
  expectCells('preview-valid', [0,1])
  check(find('.fx-board'), '未在消除特效期间检查拖动图层')
  checkOutline(0)
  chord(at(0,0,.5))
  drop(at(0,0,.5))
  await until(() => indices('filled').length > 0, '动画中无法落子')
  expectCells('filled', [0,8])
  check(find('.fx-board'), '上一手演出未继续')
  await until(() => !find('.fx-board'), '特效未清理')
  expectCells('filled', [0,8])
  await until(() => score() === 1600, '引爆和落子分数未滚动完成')
  check(JSON.parse(saved).highScore === 1600 && find('.hud-best strong').textContent === find('.hud-item-primary strong').textContent, '引爆最高分错误')
  check(!find('.fx-banner, .praise, .combo-flash'), '横幅或好评未清理')
  report('通过 · 行列与爆炸预览、动画中旋转并复用已清格、最高分')

  Math.random = () => .68 // fill two rows and columns around a 2x2 opening
  find('[aria-label="重新开始"]').click()
  await frame()
  for (const i of [0,2,4,22,38,54]) {
    await drag(at(i,.5,.5))
    expectCells('preview-valid', [i,i+1,i+8,i+9])
    drop(at(i,.5,.5))
    await frame()
  }
  const surface = find('.fx-debris')
  const surfaceSize = surface.width
  await drag(at(6,.5,.5))
  expectCells('line-preview', [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,22,23,30,31,38,39,46,47,54,55,62,63])
  const flash = until(() => find('.fx-tier-4'), '没有四线演出')
  drop(at(6,.5,.5))
  await flash
  expectCells('filled', [])
  check(find('.fx-title')?.textContent === '四线齐消' && find('.fx-halo'), '四消缺少分级喝彩或内缘光晕')
  check(JSON.parse(saved).highScore === 3130, '交叉消除计分错误')
  check(document.querySelectorAll('.fx-beam-column').length === 2 && document.querySelectorAll('.fx-shard').length === 28, '交叉扫光方向或交叉格去重错误')
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    check(surfaceSize > 0 && surface.width === surfaceSize && surface === find('.fx-debris'), '首次四消重新分配画布')
    check(getComputedStyle(surface).pointerEvents === 'none', '粒子画布拦截拖动')
    const rim = getComputedStyle(find('.fx-stage'))
    check(rim.overflow !== 'clip' || parseFloat(rim.overflowClipMargin) >= parseFloat(getComputedStyle(find('.fx-beam'), '::before').width),
      '消除光脉冲被棋盘裁切')
  }
  check(find('.fx-tier-4') && find('.bomb-pill-ready'), '四线消除反馈或升级提示缺失')
  Math.random = () => .98 // next batch contains an asymmetric L
  for (const i of [0,2]) {
    await drag(at(i,.5,.5))
    drop(at(i,.5,.5))
    await frame()
  }
  await drag(at(35,.25,.25))
  check(find('.piece-card .bomb-star'), '第九块后未得到星形炸弹')
  expectCells('preview-valid', [27,35,43,44])
  checkOutline(35)
  chord(at(35,.25,.25))
  await frame()
  expectCells('preview-valid', [34,35,36,42])
  drop(at(35,.25,.25))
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
  await drag(at(56,.5), 'touch')
  expectCells('preview-valid', [56,57])
  drop(at(56,.5), 'touch')
  await frame()
  expectCells('filled', [56,57])
  report('通过 · 手指不越过屏幕底边即可放入最后一行')
  find('[aria-label="重新开始"]').click()
  await frame()
  for (let combo = 1; combo <= 4; combo++) {
    for (const x of [0, 2, 5]) {
      await drag(at(24 + x, .5))
      if (combo > 1 && x === 0) {
        check(find('.fx-board'), '上一次全清尚未结束时应能开始拖拽')
        checkOutline(24)
      }
      drop(at(24 + x, .5))
      await frame()
    }
    expectCells('filled', [])
    const latest = find('.fx-board:last-child')
    check(latest && (combo === 1 || latest.querySelector('.fx-combo')?.textContent === 'COMBO ×' + combo),
      '快速连续消除丢失连击 ' + combo)
    check(find('.board-rim').getAnimations().length <= 1, '连续消除重复震动')
  }
  check(JSON.parse(saved).highScore === 6360, '快速拖拽后连击或全清分数有误')
  await until(() => !find('.fx-board') && score() === 6360, '连续消除未完成结算')
  check(find('.fx-debris') === surface && document.querySelectorAll('.fx-debris').length === 1,
    '连续消除或重开时没有复用画布')
  report('通过 · 连续 12 次拖放、原位四连清、冲击不叠加与计分')

  find('[aria-label="重新开始"]').click()
  await frame()
  for (const i of [7, 23, 47]) {
    card().click()
    pressKey('r')
    tapCell(i, i === 23 ? 'touch' : 'mouse')
    await frame()
    check(!document.activeElement.matches('.board-cell'), '点击后棋盘格保留焦点 ' + i)
  }
  check(find('.fx-beam-column'), '点击最右列未触发消除')
  await until(() => !find('.fx-board') && score() === 1580, '最右列消除未完成')
  expectCells('filled', [])
  card().click()
  pressKey('r')
  pressKey('Escape')
  await frame()
  check(!find('.board-cell:focus, .drop-outline, .tile-lit'), '消除后快捷键重新点亮了旧格')
  cell(47).focus({ preventScroll: true })
  check(document.activeElement === cell(47), '键盘无法聚焦棋盘格')
  await drag(at(24, .5))
  pressKey('r')
  pressKey('Escape')
  await frame()
  check(!find('.board-cell:focus, .drop-outline, .drag-ghost'), '键盘切换到拖拽后残留蓝框')
  report('通过 · 点按消列、快捷键不唤回旧焦点、键盘切换到拖拽')
  const { checkBoardMotion } = await import('./motion.jsx')
  await checkBoardMotion(check, report)
  report('全部通过')
}
const originalRandom = Math.random
run().catch(error => report('失败 · ' + error.message)).finally(() => { Math.random = originalRandom })
