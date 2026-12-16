import type { BlockedReason } from '@jillandseek/core'
import { allowAll, isAllowed, parseRobots, type Robots } from './robots.ts'

// The one fetcher (ADR-0002 point 3). Every request Jill and Seek makes to a source goes through
// it: an honest User-Agent, https only, the source's own host only, robots.txt read and cached for
// a day, requests to one host spaced out, a timeout, and retries with backoff on network errors
// only. A 403, a 429 or a challenge page stops the read and marks the source blocked; nothing here
// ever retries one, sends a cookie or pretends to be a browser.

export const REPO_URL = 'https://github.com/benburw3ll/jillandseek'

export const userAgent = (version: string) => `JillAndSeek/${version} (+${REPO_URL})`

/** One page as the fetcher read it. */
export type FetchedPage = { url: string; status: number; contentType: string; body: string }

/** What a caller may say about one request. */
export type GetOptions = {
  /**
   * What the page's own content looks like. A page that holds it may carry a captcha widget (a
   * contact form's, say) without being taken for a challenge: see `isChallenge`.
   */
  holds?: RegExp
  /**
   * What the site's own page says when the thing asked for is gone (#83): a dog taken off the list
   * between the list's read and the read of its own page. With it, a 404 or a 410, or a page that
   * says so and doesn't hold `holds`, fails with the code `gone` instead of blocking. A
   * challenge's own words and headers still block, whatever the page says.
   */
  gone?: RegExp
}

/** What a collector is given: reads pages of its own source, and nothing else. */
export type Fetcher = { get(url: string, options?: GetOptions): Promise<FetchedPage> }

/** One picture as the fetcher read it: its bytes, never decoded here. */
export type FetchedImage = { url: string; contentType: string; bytes: Uint8Array<ArrayBuffer> }

/** Reads pictures from one source's own host, under every rule a page read follows (ADR-0011 point 6). */
export type ImageFetcher = { getImage(url: string): Promise<FetchedImage> }

/** The source said no: 403, 429, a challenge page, or robots. The sweep marks it blocked. */
export class SourceBlocked extends Error {
  readonly reason: BlockedReason
  constructor(reason: BlockedReason) {
    super(`source blocked: ${reason}`)
    this.reason = reason
  }
}

/** A read that failed without a "no": its code goes into the sweep's errors. */
export class FetchFailed extends Error {
  readonly code: string
  constructor(code: string) {
    super(`fetch failed: ${code}`)
    this.code = code
  }
}

export type FetcherOptions = {
  /** The app's version, for the User-Agent. */
  version: string
  /** The clock. Every "now" comes from here, so tests can fix it. */
  now: () => Date
  /** Waits; tests pass a fake that records the waits. */
  sleep?: (ms: number) => Promise<void>
  /** The HTTP call itself; tests pass one that reaches a local fake server. */
  transport?: (url: string, init: RequestInit) => Promise<Response>
  /** The least time between two requests to one host. A robots file's longer `Crawl-delay` wins. */
  hostSpacingMs?: number
  timeoutMs?: number
  /** Retries after a network error (never after an HTTP answer). */
  retries?: number
  backoffMs?: number
  maxBytes?: number
}

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_REDIRECTS = 3

/**
 * The longest crawl delay one read can afford (#84). A host whose robots file asks for more is not
 * read at all: the read fails with `crawl-delay-too-long` instead of waiting.
 */
export const MAX_CRAWL_DELAY_MS = 10 * 60 * 1000

/** Words only a bot-check or challenge page carries, even when it answers 200. */
const CHALLENGE_MARKERS = [
  /<title>\s*just a moment/i,
  /cf-chl|challenge-platform|cf_chl_opt/i,
  /attention required!? \| cloudflare/i,
  /_incapsula_resource|incapsula incident/i,
  /px-captcha|perimeterx/i,
  /ddos protection by|checking your browser before accessing/i,
  /<title>[^<]*(captcha|access denied|are you a robot|bot check)[^<]*<\/title>/i,
  /captcha-delivery\.com/i,
  /sucuri_cloudproxy|sucuri website firewall/i,
  /\/akam\/\d+\//i,
]

/** Words that say a captcha widget is somewhere on the page: a challenge's, or a form's. */
const WIDGET_MARKERS = [
  /g-recaptcha|h-captcha|hcaptcha\.com|recaptcha\/api/i,
  /challenges\.cloudflare\.com|cf-turnstile/i,
]

/** Headers a bot-check answer carries. */
const CHALLENGE_HEADERS = ['cf-mitigated', 'x-datadome', 'x-amzn-waf-action']

/** A challenge's own sign (its headers or words), only a captcha widget, or neither. */
function challengeSign(headers: Headers, body: string): 'challenge' | 'widget' | null {
  if (CHALLENGE_HEADERS.some((h) => headers.get(h) !== null)) return 'challenge'
  if (CHALLENGE_MARKERS.some((re) => re.test(body))) return 'challenge'
  return WIDGET_MARKERS.some((re) => re.test(body)) ? 'widget' : null
}

/**
 * Whether an answer is a challenge. A challenge page stands in place of the content; a contact
 * form's captcha sits beside it. So a captcha widget is taken for a challenge, as it always was,
 * unless the caller said what the content looks like (`holds`) and the page has it. The headers
 * and the challenge pages' own words always win. Nothing here answers or passes a check: a page
 * with a widget is only read when its content is already there without one.
 */
export function isChallenge(headers: Headers, body: string, holds?: RegExp): boolean {
  const sign = challengeSign(headers, body)
  if (sign !== 'widget') return sign === 'challenge'
  // `search` ignores a pattern's lastIndex, so a global pattern gives the same answer every time.
  return holds === undefined || body.search(holds) === -1
}

/**
 * Whether an answer is the site's own word that the thing asked for is gone: a 404 or a 410, or
 * a page that says so in the caller's words (`gone`). A page with the content (`holds`) is never
 * gone. The caller checks a challenge's own sign first: that always blocks.
 */
function saysGone(status: number, body: string, gone: RegExp, holds: RegExp | undefined): boolean {
  if (holds !== undefined && body.search(holds) !== -1) return false
  return status === 404 || status === 410 || body.search(gone) !== -1
}

export type SharedFetcher = {
  /** A fetcher that reads only the host of `sourceUrl`. */
  forSource(sourceUrl: string): Fetcher
  /** One that reads only pictures, from the host of `sourceUrl`. A stand-in fetcher may leave it out. */
  imagesFor?(sourceUrl: string): ImageFetcher
}

export function createFetcher(options: FetcherOptions): SharedFetcher {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
  const transport = options.transport ?? ((url: string, init: RequestInit) => fetch(url, init))
  const spacing = options.hostSpacingMs ?? 5_000
  const timeoutMs = options.timeoutMs ?? 20_000
  const retries = options.retries ?? 2
  const backoffMs = options.backoffMs ?? 2_000
  const maxBytes = options.maxBytes ?? 5_000_000
  const headers = { 'user-agent': userAgent(options.version), accept: 'text/html,application/json;q=0.9,*/*;q=0.5' }
  const imageHeaders = { ...headers, accept: 'image/jpeg,image/*;q=0.8' }
  const lastRequestAt = new Map<string, number>()
  const robotsCache = new Map<string, { robots: Robots; at: number }>()

  /** The time between two requests to a host: the default, or its robots file's crawl delay when that is longer. */
  function spacingFor(host: string): number {
    const delay = robotsCache.get(host)?.robots.crawlDelaySeconds ?? null
    return delay === null ? spacing : Math.max(spacing, Math.ceil(delay * 1000))
  }

  /** One HTTP request, spaced from the last one to its host, with retries on network errors only. */
  async function request(url: URL, asking: Record<string, string> = headers): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const last = lastRequestAt.get(url.host)
      if (last !== undefined) {
        const wait = last + spacingFor(url.host) - options.now().getTime()
        if (wait > 0) await sleep(wait)
      }
      lastRequestAt.set(url.host, options.now().getTime())
      try {
        return await transport(url.href, {
          headers: asking,
          redirect: 'manual',
          credentials: 'omit',
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (error) {
        if (attempt >= retries) {
          throw new FetchFailed(error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network')
        }
        await sleep(backoffMs * 2 ** attempt)
      }
    }
  }

  /** Checks one URL before it is asked for: https, the source's host, no user or password. */
  function checkUrl(url: URL, host: string): void {
    if (url.protocol !== 'https:') throw new FetchFailed('not-https')
    if (url.username !== '' || url.password !== '') throw new FetchFailed('url-credentials')
    if (url.host !== host) throw new FetchFailed('other-host')
  }

  /** Throws SourceBlocked for a "no" answer before any of its body is read: 401, 403, 429, or too large. */
  async function refuseStatus(res: Response): Promise<void> {
    if (res.status === 403 || res.status === 401) {
      await res.body?.cancel()
      throw new SourceBlocked('http-403')
    }
    if (res.status === 429) {
      await res.body?.cancel()
      throw new SourceBlocked('http-429')
    }
    const length = Number(res.headers.get('content-length') ?? '0')
    if (length > maxBytes) {
      await res.body?.cancel()
      throw new FetchFailed('too-large')
    }
  }

  /**
   * Throws SourceBlocked for a "no" answer, and FetchFailed('gone') for the site's own word that
   * the thing asked for is gone, when the caller said what that looks like (`look.gone`).
   */
  async function refuseNo(res: Response, look: GetOptions = {}): Promise<string> {
    await refuseStatus(res)
    const body = new TextDecoder().decode(await readCapped(res))
    if (look.gone !== undefined && challengeSign(res.headers, body) !== 'challenge') {
      if (saysGone(res.status, body, look.gone, look.holds)) throw new FetchFailed('gone')
    }
    if (isChallenge(res.headers, body, look.holds)) throw new SourceBlocked('challenge')
    return body
  }

  /** Reads a body, stopping as soon as it passes the size cap. */
  async function readCapped(res: Response): Promise<Uint8Array<ArrayBuffer>> {
    if (res.body === null) return new Uint8Array(0)
    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel()
          throw new FetchFailed('too-large')
        }
        chunks.push(value)
      }
    } catch (error) {
      if (error instanceof FetchFailed) throw error
      throw new FetchFailed(error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network')
    }
    return new Uint8Array(Buffer.concat(chunks))
  }

  /** GETs `start`, following only same-host https redirects. */
  async function getFollowing(
    start: URL,
    host: string,
    beforeEach: (url: URL) => Promise<void>,
    asking: Record<string, string> = headers,
  ) {
    let url = start
    for (let hop = 0; ; hop++) {
      checkUrl(url, host)
      await beforeEach(url)
      const res = await request(url, asking)
      if (res.status >= 300 && res.status < 400 && res.headers.has('location')) {
        await res.body?.cancel()
        if (hop >= MAX_REDIRECTS) throw new FetchFailed('too-many-redirects')
        let next: URL
        try {
          next = new URL(res.headers.get('location') ?? '', url)
        } catch {
          throw new FetchFailed('redirect-refused')
        }
        if (next.protocol !== 'https:' || next.host !== host) throw new FetchFailed('redirect-refused')
        url = next
        continue
      }
      return { url, res }
    }
  }

  /** The robots rules for a host, read at most once a day. */
  async function robotsFor(host: string): Promise<Robots> {
    const cached = robotsCache.get(host)
    const now = options.now().getTime()
    if (cached !== undefined && now - cached.at < DAY_MS) return cached.robots
    const { res } = await getFollowing(new URL(`https://${host}/robots.txt`), host, async () => {})
    let robots: Robots
    if (res.status >= 200 && res.status < 300) {
      robots = parseRobots(await refuseNo(res))
    } else if (res.status === 401 || res.status === 403 || res.status === 429) {
      await refuseNo(res)
      throw new FetchFailed('robots-unreachable')
    } else if (res.status >= 400 && res.status < 500) {
      // RFC 9309: an unavailable robots file (404 and the like) means no rules.
      await res.body?.cancel()
      robots = allowAll
    } else {
      // A server error or an unfollowed redirect: assume nothing is allowed, and try again later.
      await res.body?.cancel()
      throw new FetchFailed('robots-unreachable')
    }
    robotsCache.set(host, { robots, at: now })
    return robots
  }

  /** Throws unless the host's robots file allows this address, at a pace a read can keep. */
  async function obeyRobots(host: string, url: URL): Promise<void> {
    const robots = await robotsFor(host)
    if (!isAllowed(robots, url.pathname + url.search)) throw new SourceBlocked('robots')
    // A pace the site asks for is kept; one longer than a read can afford is not waited out.
    if ((robots.crawlDelaySeconds ?? 0) * 1000 > MAX_CRAWL_DELAY_MS) throw new FetchFailed('crawl-delay-too-long')
  }

  return {
    forSource(sourceUrl: string): Fetcher {
      const source = new URL(sourceUrl)
      if (source.protocol !== 'https:') throw new FetchFailed('not-https')
      const host = source.host
      let blocked: SourceBlocked | null = null
      return {
        async get(raw: string, getOptions: GetOptions = {}): Promise<FetchedPage> {
          if (blocked !== null) throw blocked
          try {
            let url: URL
            try {
              url = new URL(raw)
            } catch {
              throw new FetchFailed('bad-url')
            }
            const checkRobots = (u: URL) => obeyRobots(host, u)
            const { url: final, res } = await getFollowing(url, host, checkRobots)
            const body = await refuseNo(res, getOptions)
            if (res.status < 200 || res.status >= 300) throw new FetchFailed(`http-${res.status}`)
            // An empty answer (a 202 or 204, say) is never a full read of anything.
            if (body.trim() === '') throw new FetchFailed('empty-page')
            return { url: final.href, status: res.status, contentType: res.headers.get('content-type') ?? '', body }
          } catch (error) {
            if (error instanceof SourceBlocked) blocked = error
            throw error
          }
        },
      }
    },

    imagesFor(sourceUrl: string): ImageFetcher {
      const source = new URL(sourceUrl)
      if (source.protocol !== 'https:') throw new FetchFailed('not-https')
      const host = source.host
      let blocked: SourceBlocked | null = null
      return {
        /**
         * One picture, by the same rules as a page: https, the source's own host, robots, the
         * spacing, and a "no" (401, 403, 429, a challenge's headers, or a page standing where the
         * picture should be that reads as a challenge) blocks it. An answer that is not a picture
         * fails without a block.
         */
        async getImage(raw: string): Promise<FetchedImage> {
          if (blocked !== null) throw blocked
          try {
            let url: URL
            try {
              url = new URL(raw)
            } catch {
              throw new FetchFailed('bad-url')
            }
            const checkRobots = (u: URL) => obeyRobots(host, u)
            const { url: final, res } = await getFollowing(url, host, checkRobots, imageHeaders)
            await refuseStatus(res)
            const contentType = res.headers.get('content-type') ?? ''
            if (!/^image\//i.test(contentType)) {
              const body = new TextDecoder().decode(await readCapped(res))
              // A challenge's own sign blocks whatever the status. A captcha widget alone blocks only on
              // a 2xx: a gone dog's 404 or 410 page loads the site's captcha script for its contact
              // form, and is the site's word that the picture is gone, not a check (#83).
              const sign = challengeSign(res.headers, body)
              const ok = res.status >= 200 && res.status < 300
              if (sign === 'challenge' || (sign === 'widget' && ok)) throw new SourceBlocked('challenge')
              throw new FetchFailed(ok ? 'not-an-image' : `http-${res.status}`)
            }
            if (CHALLENGE_HEADERS.some((h) => res.headers.get(h) !== null)) {
              await res.body?.cancel()
              throw new SourceBlocked('challenge')
            }
            if (res.status < 200 || res.status >= 300) {
              await res.body?.cancel()
              throw new FetchFailed(`http-${res.status}`)
            }
            const bytes = await readCapped(res)
            if (bytes.byteLength === 0) throw new FetchFailed('empty-image')
            return { url: final.href, contentType, bytes }
          } catch (error) {
            if (error instanceof SourceBlocked) blocked = error
            throw error
          }
        },
      }
    },
  }
}
