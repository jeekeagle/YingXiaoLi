// ---------------------------------------------------------------------------
// 签到码的二维码
//
// 为什么自己拼 SVG 而不是用库直接出图：
//   签到码要投在教室投影上，也要在教师自己手机上看一眼确认能扫。
//   SVG 矢量放大不糊，投影仪把 320px 的码拉到两米宽也不会出现马赛克——
//   而位图在这个尺寸下二维码的模块会糊成一片，学生扫不出来。
//
// 用 qrcode 库生成矩阵（这部分不该自己写，纠错级别与掩码有规范），
// 排版在这里：留白必须够（标准要求 4 个模块的静区），
// 模块之间不能有缝——留缝的话某些扫描器会把相邻模块读成一条。
// ---------------------------------------------------------------------------

import QRCode from 'qrcode'

/** 纠错级别 M：15% 容错。投影反光、屏幕有污渍时仍能扫出来，又不至于让码变太密 */
const ERROR_CORRECTION = 'M'

export interface QrSvgOptions {
  /** 一个模块占多少像素（不含静区）。4 的话 29 模块的码约 148px，投影上再放大 */
  moduleSize?: number
  /** 静区宽度，单位是模块数。标准要求至少 4 */
  margin?: number
  /** 前景色。默认纯黑：扫描器对对比度的要求比审美高 */
  dark?: string
  /** 背景色。默认纯白，不要改成深色——深色底浅色码在弱光投影下识别率明显下降 */
  light?: string
}

/**
 * 生成二维码 SVG 字符串。
 *
 * 返回的是一段可以直接塞进页面的 SVG（用 dangerouslySetInnerHTML 或作为图片 src）。
 * 尺寸按模块数算，不写死宽高——同一个函数在投影大屏和教师手机上都能用。
 */
export function checkinQrSvg(text: string, options: QrSvgOptions = {}): string {
  const { moduleSize = 4, margin = 4, dark = '#000000', light = '#ffffff' } = options

  const qr = QRCode.create(text, { errorCorrectionLevel: ERROR_CORRECTION })
  const size = qr.modules.size
  const data = qr.modules.data

  const total = size + margin * 2
  const px = total * moduleSize

  // 一条 path 画完所有深色模块：比 rect 少几百个节点，SVG 体积小一个量级。
  // 每个模块画成比格距大 0.02 的方块，把相邻模块之间的缝盖掉。
  const unit = moduleSize + 0.02
  const parts: string[] = []
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (!data[row * size + col]) continue
      const x = (col + margin) * moduleSize
      const y = (row + margin) * moduleSize
      parts.push(`M${x} ${y}h${unit}v${unit}h-${unit}z`)
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${px} ${px}" width="${px}" height="${px}"`,
    ` role="img" aria-label="课堂签到二维码">`,
    `<rect width="${px}" height="${px}" fill="${light}"/>`,
    `<path d="${parts.join('')}" fill="${dark}"/>`,
    `</svg>`,
  ].join('')
}
