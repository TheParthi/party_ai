// What several tests do.
export async function signIn(page, user) {
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password', { exact: true }).fill(user.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('navigation', { name: 'Places' }).waitFor()
}
/** In the bar, where everybody signs in after the first start. */
export async function signInBar(bar, user) {
  await bar.getByRole('button', { name: 'Log in' }).click()
  await bar.getByLabel('Email').fill(user.email)
  await bar.getByLabel('Password', { exact: true }).fill(user.password)
  await bar.getByRole('button', { name: 'Log in' }).click()
  await bar.getByText('Waiting for input').waitFor()
}
export const openMenu = (bar) => bar.getByTitle('Open the menu').click()
export const go = (page, place) => page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: place }).click()
export const answered = (page) => page.getByRole('button', { name: 'Write the answer again' }).waitFor({ timeout: 12_000 })
export async function ask(page, text) {
  await page.getByRole('textbox').fill(text)
  await page.keyboard.press('Enter')
}
