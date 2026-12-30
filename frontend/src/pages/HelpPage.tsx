import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/accordion'

const SUPPORT_EMAIL = 'info@agilityringplanner.com'

const FAQS: { id: string; question: string; answer: React.ReactNode }[] = [
  {
    id: 'gaps',
    question: 'Why are there gaps between the classes?',
    answer: (
      <>
        <p>
          Handlers need time to walk the course before the first dog runs. If the next class uses a
          different course, there is extra time on top to rebuild it.
        </p>
        <p>
          Two classes that share a course — same type and the same grade range — only need the
          walk, so the rebuild time is left out. Small classes on the same course can also share
          one walk, which removes the gap between them. You can change the walk and rebuild times
          under <strong>Show settings</strong>.
        </p>
      </>
    ),
  },
  {
    id: 'shared-walk',
    question: 'Can several classes walk the course together?',
    answer: (
      <>
        <p>
          Yes. From 1 January 2027, Royal Kennel Club rules allow up to three classes to share one
          course walk when they have fewer than 40 entries in total. They have to run one after
          another in the same ring, on the same course, with no lunch break between them.
        </p>
        <p>
          Where that's possible, the board shows <strong>Walk together</strong> in the gap between
          two classes. Click it and the gap closes, a bracket joins the classes, and the rest of the
          ring moves earlier. That can add or remove clashes in other rings, so check the count
          afterwards. You can also use <strong>Walk with next class</strong> and{' '}
          <strong>Stop sharing walk</strong> in a class's Move menu.
        </p>
        <p>
          Moving a class, or dragging lunch between two of them, can end a shared walk. The planner
          tells you when it does, and you can undo it. Auto-order keeps shared walks together.
        </p>
        <p>
          When you export, every class in a shared walk gets a * after its name, so it shows on the
          ring plan Agility Plaza publishes. The rules say competitors must be told before the day
          of the show, so explain what the * means. Two shared walks can be next to each other, so
          say which classes walk together too.
        </p>
        <p>
          If you import the file again, the shared walks come back. If late entries have taken one
          to 40 or more, it's left out and the planner tells you which classes were in it.
        </p>
      </>
    ),
  },
  {
    id: 'move-anywhere',
    question: "Why can't I move a class to any time I'd like?",
    answer: (
      <>
        <p>
          Start times are worked out rather than typed in. Each class takes its number of entries
          multiplied by the seconds per dog, and the walk and course-change gaps are added between
          them. Dragging a class changes the <strong>running order</strong>, and the times follow
          from there.
        </p>
        <p>
          This is what keeps a plan runnable — you can't accidentally start a class before the
          previous one has finished. If you need a class to begin at a particular time, pin it.
        </p>
      </>
    ),
  },
  {
    id: 'pinning',
    question: 'What does pinning a class do?',
    answer: (
      <>
        <p>
          A pin holds a class at a fixed time, so it stays put no matter what moves around it.
          Everything after it in the ring flows on from the pin. Use it for a class that has to
          start at a set time, or to hold a gap open for a prizegiving or a course build.
        </p>
        <p>
          Hover a class and click the pin icon to fix it where it currently runs. Dragging a pinned
          class moves its pin. Pin a class later than it would naturally run and the ring simply
          waits; pin it earlier than the class before it can finish and the card turns red, so you
          can see the conflict and decide what to move.
        </p>
      </>
    ),
  },
  {
    id: 'lunch',
    question: 'Can I change the lunch break for one ring only?',
    answer: (
      <>
        <p>
          Yes. Each ring gets its own break, placed at the class boundary closest to 1pm but never
          inside a shared course walk. Drag the lunch block up or down to move it, or click the × to
          take it out of that ring — the other rings keep theirs.
        </p>
        <p>
          To bring a break back, open the ring's options menu and tick{' '}
          <strong>Include lunch break</strong>. The length applies to every ring and is set under{' '}
          <strong>Show settings</strong>.
        </p>
        <p>
          Handlers walk the next course during the break, so the walk time afterwards isn't charged
          twice. A course change after lunch is still added.
        </p>
      </>
    ),
  },
  {
    id: 'save',
    question: 'How do I save my plan?',
    answer: (
      <p>
        Click <strong>Save plan</strong> at the top of the planner. You'll need an account, and
        you'll be prompted to create one if you don't have one yet. Saving again overwrites the
        same plan rather than creating a second copy.
      </p>
    ),
  },
  {
    id: 'export',
    question: 'How do I export my plan?',
    answer: (
      <p>
        Click <strong>Export</strong> at the top of the planner to download an .xlsx file. Your plan
        is saved first, then exported in the same format Agility Plaza produced, so it can go
        straight back in. You'll need a free account to export, and you'll be prompted to create
        one if you don't have one yet. Because the plan is saved first, it counts towards a free
        account's one saved plan; beta accounts can save as many as they like.
      </p>
    ),
  },
  {
    id: 'sharing',
    question: 'How can I share my ring plan with others?',
    answer: (
      <p>
        Sharing inside the app isn't available yet. For now, export your plan and send the file on.
        It's something we're working towards — if it would make a difference to you, tell us at{' '}
        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> and it'll help us prioritise it.
      </p>
    ),
  },
  {
    id: 'empty-class',
    question: 'Why is there an empty class in my ring plan?',
    answer: (
      <p>
        A class whose entry count was blank, or wasn't a number, in the imported sheet comes through
        with zero entries. Zero dogs means zero minutes of running, and a class card's height
        matches how long it takes — so it appears as a thin sliver with no room for text. Hover it
        to see which class it is. Correct the entry count in Agility Plaza and import the file
        again.
      </p>
    ),
  },
  {
    id: 'suggestions',
    question: 'How can I suggest a new feature or an improvement?',
    answer: (
      <p>
        Email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. We build this around what
        show managers actually run into, so specifics about your show and what slowed you down are
        genuinely useful.
      </p>
    ),
  },
]

export default function HelpPage() {
  return (
    <div className="max-w-screen-sm mx-auto px-6 py-8">
      <h1 className="text-3xl font-extrabold tracking-[-0.02em]">Help</h1>
      <p className="mt-3 text-muted-foreground">
        Answers to the questions we're asked most. Need a hand with something else? Email us at{' '}
        <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
          {SUPPORT_EMAIL}
        </a>
        .
      </p>

      <Accordion className="mt-6">
        {FAQS.map(faq => (
          <AccordionItem key={faq.id} value={faq.id}>
            <AccordionTrigger>{faq.question}</AccordionTrigger>
            <AccordionContent>{faq.answer}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  )
}
