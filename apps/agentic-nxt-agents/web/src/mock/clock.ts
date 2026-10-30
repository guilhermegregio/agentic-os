// Datas relativas a "agora" para o mock não envelhecer.
export const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
export const hoursAgo = (h: number) => minutesAgo(h * 60)
export const daysAgo = (d: number) => minutesAgo(d * 1440)
