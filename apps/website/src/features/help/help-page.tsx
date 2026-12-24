import { useOnlinePayment } from '@/components/payment'
import { Sections, type Part } from '@/components/sections'
import { Selected } from '@/components/selected'
import { usePage } from '@/lib/use-page'
import { Case } from '../reading/reading-page'
import { useSite } from '../site/api'
import { keys, topics, type Topic } from './content'
import { KeyTables } from './key-table'

export function Component() {
  usePage('Help', 'Installing Party, its keys, limits and paying, what is sent and stored, and listening to calls.')
  const site = useSite().data
  const [start, ...rest] = topics({
    email: site?.support_email,
    online: useOnlinePayment() !== 'OFF',
    links: site?.password_links ?? false,
  })
  return (
    <div className="page pt-8 pb-28 md:pt-14">
      <h1 className="type-question">
        <Selected>What do you want to know?</Selected>
      </h1>
      <div className="mt-12 md:mt-20">
        <Sections name="Topics" kind="topics" parts={[start!, keys, ...rest].map(toPart)} />
      </div>
    </div>
  )
}

const toPart = ({ id, title, answers }: Topic): Part => ({
  id,
  title,
  content: (
    <div className="space-y-9">
      {id === 'keys' && <KeyTables />}
      {answers.map(({ question, answer }) => (
        <Case key={question} title={question}>
          {answer}
        </Case>
      ))}
    </div>
  ),
})
