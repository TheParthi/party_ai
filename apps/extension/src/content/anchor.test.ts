import { chooseSide, place } from './anchor'

const laptop = { width: 1366, height: 650 }
const text = (left: number, right: number, top: number, bottom: number) => ({ left, right, top, bottom })
const answer = { width: 460, height: 260 }
const program = { width: 760, height: 420 }

describe('the side of the text', () => {
  it('is below it, and above it where only that has the room', () => {
    expect(chooseSide(text(300, 700, 100, 140), answer, laptop, true)).toEqual({ side: 'below', room: { width: 1350, height: 494 } })
    expect(chooseSide(text(300, 700, 500, 560), answer, laptop, true)).toEqual({ side: 'above', room: { width: 1350, height: 484 } })
  })

  it('is beside a text that is as high as the window', () => {
    // The problem on the left and the editor on the right.
    expect(chooseSide(text(20, 580, 90, 1200), program, laptop, true)).toEqual({ side: 'right', room: { width: 770, height: 634 } })
    expect(chooseSide(text(800, 1340, -300, 640), program, laptop, true)).toMatchObject({ side: 'left', room: { width: 784 } })
    // Narrower than a program likes, but it does not cover the problem.
    expect(chooseSide(text(20, 800, 90, 640), program, laptop, true)).toMatchObject({ side: 'right', room: { width: 550 } })
  })

  it('leaves the text free in the middle of a small window, and the answer scrolls', () => {
    expect(chooseSide(text(264, 1097, 277, 392), answer, laptop, true)).toMatchObject({ side: 'above', room: { height: 261 } })
    expect(chooseSide(text(264, 1097, 260, 400), answer, laptop, true)).toMatchObject({ side: 'above', room: { height: 244 } })
    expect(chooseSide(text(264, 1097, 250, 390), answer, laptop, true)).toMatchObject({ side: 'below', room: { height: 244 } })
  })

  it('is over the text only where nothing else is left', () => {
    expect(chooseSide(text(100, 1300, 60, 600), answer, laptop, true)).toEqual({ side: 'over', room: { width: 1350, height: 260 } })
    expect(chooseSide(text(-50, 2000, -900, 3000), program, laptop, true)).toMatchObject({ side: 'over', room: { height: 420 } })
  })

  it('follows a text that was scrolled out of the window to its edge', () => {
    expect(chooseSide(text(300, 700, -400, -300), answer, laptop, true)).toMatchObject({ side: 'below', room: { height: 634 } })
    expect(chooseSide(text(300, 700, 900, 1000), answer, laptop, true)).toMatchObject({ side: 'above', room: { height: 634 } })
  })

  it('takes nothing smaller for what has a size of its own', () => {
    const bar = { width: 450, height: 42 }
    expect(chooseSide(text(300, 700, 560, 600), bar, laptop, false)).toMatchObject({ side: 'above' })
    expect(chooseSide(text(20, 1000, 0, 650), bar, laptop, false)).toMatchObject({ side: 'over' })
    expect(chooseSide(text(20, 800, 0, 650), bar, laptop, false)).toMatchObject({ side: 'right' })
  })
})

it('puts the left edge on that of the text, and stays inside the window', () => {
  const element = document.createElement('div')
  Object.defineProperties(element, { offsetWidth: { value: 460 }, offsetHeight: { value: 200 } })
  const at = (...edges: [number, number, number, number]) => {
    place(element, () => text(...edges), 260)
    return [element.style.left, element.style.top]
  }
  const { innerWidth, innerHeight } = window
  expect(at(300, 340, 100, 140)).toEqual(['300px', '148px'])
  expect(at(innerWidth - 60, innerWidth - 10, 100, 140)).toEqual([`${innerWidth - 468}px`, '148px'])
  expect(at(300, 340, innerHeight - 90, innerHeight - 50)).toEqual(['300px', `${innerHeight - 298}px`])
  expect(element.style.getPropertyValue('--room')).toBe(`${innerHeight - 106}px`)
})

it('stands in the middle of a point, where nothing is selected', () => {
  const element = document.createElement('div')
  Object.defineProperties(element, { offsetWidth: { value: 460 }, offsetHeight: { value: 200 } })
  place(element, () => text(500, 500, 0, 130), 260)
  expect([element.style.left, element.style.top]).toEqual(['270px', '138px'])
})
