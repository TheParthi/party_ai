import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { chromeMock } from '~/test/chrome'
import { Invite } from './invite'

it('offers the bar until a site is allowed, and asks Chrome straight from the click', async () => {
  const { permissions } = chromeMock()
  render(<Invite />)
  await userEvent.click(await screen.findByRole('button', { name: 'Turn on for all sites' }))
  expect(permissions.request).toHaveBeenCalledWith({ origins: ['<all_urls>'] })
  permissions.getAll.mockResolvedValue({ origins: ['<all_urls>'] })
  await act(async () => void permissions.onAdded.dispatch({}))
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})
