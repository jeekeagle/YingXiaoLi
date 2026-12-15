// 临时脚本：生成验证用的中文 docx 与 PDF（用完即删）
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'

const outDir = path.join(process.cwd(), 'data', 'tmp')
fs.mkdirSync(outDir, { recursive: true })

const paras = [
  '《市场营销原理》第三章 定价与边际成本（上课本节选）',
  '一、边际成本：每多生产一单位产品所增加的成本。奶茶店在日均销量 200 杯以内时，边际成本约为每杯 3 元。',
  '二、需求价格弹性：价格每上涨 1 元，价格敏感型顾客的购买量下降约 12%，品质尝鲜型下降约 4%。',
  '三、课堂案例：某奶茶店把招牌奶茶从 12 元涨到 15 元，单杯毛利从 6 元升到 9 元，但销量下降 18%。',
  '四、讨论题：涨价后的总利润是升是降？请用边际成本与需求弹性两个概念解释，并说明对哪一类顾客影响最大。',
  '五、课后任务：记录身边一家小店的一次调价，写 200 字分析它为什么成功或失败。',
]

const xmlEscape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const body = paras
  .map((p) => `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(p)}</w:t></w:r></w:p>`)
  .join('')
const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`

const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`

const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

const zip = new JSZip()
zip.file('[Content_Types].xml', contentTypes)
zip.file('_rels/.rels', rels)
zip.file('word/document.xml', documentXml)
const buf = await zip.generateAsync({ type: 'nodebuffer' })
fs.writeFileSync(path.join(outDir, '定价与边际成本-上课本.docx'), buf)
console.log('docx', buf.length, 'bytes')

// 最小可用 PDF（ASCII 文本，Helvetica）
const lines = [
  'Pricing and Marginal Cost - Handout',
  'Marginal cost is the extra cost of producing one more unit.',
  'A milk tea shop raised its price from 12 to 15 yuan per cup.',
  'Cups sold fell by 18 percent, while gross margin rose from 6 to 9 yuan.',
  'Question: did total profit go up or down? Explain with demand elasticity.',
]
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
let stream = 'BT /F1 14 Tf 50 760 Td 18 TL\n'
for (const line of lines) stream += `(${esc(line)}) Tj T*\n`
stream += 'ET\n'
const objs = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}endstream`,
]
let pdf = '%PDF-1.4\n'
const offsets = [0]
objs.forEach((obj, i) => {
  offsets.push(Buffer.byteLength(pdf, 'latin1'))
  pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`
})
const xrefPos = Buffer.byteLength(pdf, 'latin1')
pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
for (let i = 1; i <= objs.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`
fs.writeFileSync(path.join(outDir, 'handout-pricing.pdf'), Buffer.from(pdf, 'latin1'))
console.log('pdf', Buffer.byteLength(pdf, 'latin1'), 'bytes')
