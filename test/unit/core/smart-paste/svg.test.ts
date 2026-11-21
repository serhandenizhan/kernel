import { describe, it, expect } from 'vitest'
import { convertPaste } from '@core/smart-paste'

const opts = { stripCitations: true, latexLineHeuristic: true, unfencedCodeHeuristic: true }

describe('yapıştırılan HTML içindeki SVG grafikler', () => {
  const html =
    '<p>Önce</p><svg viewBox="0 0 400 200" class="chart"><script>alert(1)</script><rect onclick="x()" fill="var(--c, #ff0000)" width="5" height="5"/><text fill="currentColor" style="fill: var(--text-1)">A</text><a href="https://kotu.example"><circle r="1"/></a><foreignObject><div>x</div></foreignObject></svg><p>Sonra</p>'

  it('replaces each svg with an image placeholder in place', () => {
    const r = convertPaste({ text: 'Önce Sonra', html }, opts)
    expect(r.svgs).toHaveLength(1)
    expect(r.markdown).toMatch(/Önce\n\n!\[\]\(kernel-svg:0\)\n\nSonra/)
  })

  it('sanitizes the svg and freezes theme colors', () => {
    const svg = convertPaste({ text: '', html }, opts).svgs[0]!
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(svg).not.toMatch(/script|onclick|foreignObject|kotu\.example/i)
    expect(svg).toContain('fill="#ff0000"')
    expect(svg).not.toContain('currentColor')
    expect(svg).not.toContain('var(')
    expect(svg).toContain('<circle')
  })

  it('ignores tiny icon svgs', () => {
    const r = convertPaste({ text: 'a', html: '<p>a <svg width="12" height="12" viewBox="0 0 12 12"><path d="M0 0h1"/></svg></p><ul><li>b</li></ul>' }, opts)
    expect(r.svgs).toHaveLength(0)
  })
})

describe('svg sanitizer allowlist', () => {
  it('drops animation, handler and external url references, binds xlink', () => {
    const html = '<svg viewBox="0 0 400 200"><a href="#x"><set attributeName="href" to="javascript:alert(1)"/></a><animate attributeName="x"/><style>@import url(https://x.example/a.css); .k{fill:red}</style><rect style="fill:url(https://x.example/p.svg)" width="10" height="10"/><rect fill="url(#g)" width="5" height="5"/><use href="#g"/></svg>'
    const svg = convertPaste({ text: '', html }, opts).svgs[0]!
    expect(svg).not.toMatch(/<set|<animate|javascript|x\.example|@import/)
    expect(svg).toContain('url(#g)')
    expect(svg).toContain('.k{fill:red}')
  })
  it('ignores svgs without any size information (decorative logos)', () => {
    expect(convertPaste({ text: 'a', html: '<p>a</p><svg><path d="M0 0h100v100"/></svg><ul><li>b</li></ul>' }, opts).svgs).toHaveLength(0)
  })

  it('blocks <style> rawtext breakout and CSS escape/comment url bypasses', () => {
    const html =
      '<svg viewBox="0 0 200 200"><style>&lt;/style&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;foreignObject/&gt;&lt;image href="https://evil.example/x"/&gt;&lt;style&gt; .a{background:\\75rl(https://evil.example/a)} .b{background:url/**/(https://evil.example/b)} @\\69mport "https://evil.example/c.css";</style><rect width="10" height="10" style="fill: \\75rl(https://evil.example/d)"/></svg>'
    const svg = convertPaste({ text: '', html }, opts).svgs[0]!
    expect(svg).not.toMatch(/<script|<foreignObject|<image|evil\.example/i)
  })

  it('accepts viewBox with leading or trailing whitespace', () => {
    const html = '<svg viewBox=" 0 0 800 600 "><rect width="10" height="10"/></svg>'
    const svgs = convertPaste({ text: '', html }, opts).svgs
    expect(svgs).toHaveLength(1)
    expect(svgs[0]).toContain('width="800"')
    expect(svgs[0]).toContain('height="600"')
  })

  it('preserves backslashes and CSS-comment-like strings in visible text nodes while still cleaning colors and external urls', () => {
    const html =
      '<svg viewBox="0 0 200 200"><text x="1" y="1">\\alpha and C:\\Bin</text><text>a /* b */ c</text><tspan>a /* b */ c</tspan><title>\\beta /* note */</title><desc>C:\\Users\\name</desc><text>var(--c) currentColor url(https://evil.example/x)</text></svg>'
    const svg = convertPaste({ text: '', html }, opts).svgs[0]!
    expect(svg).toContain('<text x="1" y="1">\\alpha and C:\\Bin</text>')
    expect(svg).toContain('<text>a /* b */ c</text>')
    expect(svg).toContain('<tspan>a /* b */ c</tspan>')
    expect(svg).toContain('<title>\\beta /* note */</title>')
    expect(svg).toContain('<desc>C:\\Users\\name</desc>')
    expect(svg).not.toContain('var(')
    expect(svg).not.toContain('currentColor')
    expect(svg).not.toContain('evil.example')
  })

  it('keeps CSS hardening in <style> tags and attributes without breaking on non-injection style rules', () => {
    const breakoutHtml =
      '<svg viewBox="0 0 200 200"><style>&lt;/style&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;style&gt;</style></svg>'
    const breakoutSvg = convertPaste({ text: '', html: breakoutHtml }, opts).svgs[0]!
    expect(breakoutSvg).not.toContain('<script')
    expect(breakoutSvg).toContain('<style></style>')

    const cssBypassHtml =
      '<svg viewBox="0 0 200 200"><style>.ok{fill:red}.a{background:\\75rl(http://x.test/a)}.b{background:url/**/(http://x.test/b)}@\\69mport "http://x.test/c.css";</style><rect width="10" height="10" style="fill:\\75rl(http://x.test/a)"/><image href="http://x.test/i.png"/><foreignObject><div>x</div></foreignObject></svg>'
    const cssBypassSvg = convertPaste({ text: '', html: cssBypassHtml }, opts).svgs[0]!
    expect(cssBypassSvg).not.toMatch(/x\.test|<image|<foreignObject/i)
    expect(cssBypassSvg).toContain('style="fill:none"')
    expect(cssBypassSvg).toContain('.ok{fill:red}')
  })
})
