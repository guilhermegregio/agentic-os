// `boot` não é feature: o boot nunca registra a si mesmo.
export function register() {
  throw new Error('boot não deveria ser registrado como feature')
}
