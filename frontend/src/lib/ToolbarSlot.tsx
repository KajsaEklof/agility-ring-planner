import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * A "slot" in the plan page's toolbar that a component further down the page
 * can fill with its own controls.
 *
 * Why it exists: the plan page draws a single toolbar across the top, but the
 * controls for the day you are looking at (the clash count, "Next clash",
 * "Auto-order") belong to `DayPlanView`, which owns that day's state (which
 * clash is selected, whether the clash list is open). Moving all of that state
 * up into the page would be a large rewrite. Instead the page leaves an empty
 * element in its toolbar and shares it through this context, and `DayPlanView`
 * draws its controls into it with a portal.
 *
 * A React context is a value that a parent makes available to every component
 * below it without passing it through each layer as a prop. Here the value is
 * the toolbar's empty element (an `HTMLElement`, e.g. the `<div>` that sits
 * between the day tabs and the Save button), or `null` before the page has
 * finished drawing it.
 */
const ToolbarSlotContext = createContext<HTMLElement | null>(null)

/**
 * Makes the toolbar's slot element available to everything inside it.
 *
 * Inputs: `slot`, the empty toolbar element (or null until it is drawn), and
 * `children`, the part of the page that may fill it, e.g. the day boards.
 * The context itself stays private to this file so that only `ToolbarPortal`
 * can use it, which keeps the file to components (a rule of the hot-reload
 * tool the dev server uses to swap edited components in without a reload).
 */
export function ToolbarSlotProvider({ slot, children }: { slot: HTMLElement | null; children: ReactNode }) {
  return <ToolbarSlotContext.Provider value={slot}>{children}</ToolbarSlotContext.Provider>
}

/**
 * Draws `children` inside the toolbar slot instead of where this component
 * sits on the page.
 *
 * It uses a portal (`createPortal`): React renders the children into a
 * different element of the page while they still behave as part of the
 * component that wrote them, so they keep receiving its state, context
 * (such as tooltip settings) and event handlers.
 *
 * Input: `children`, the controls to show, e.g. the "Next clash" button.
 * Output: nothing at this position. While there is no slot (outside the plan
 * page, or during the very first render before the toolbar exists) it renders
 * nothing at all; React renders again as soon as the slot appears.
 */
export function ToolbarPortal({ children }: { children: ReactNode }) {
  const slot = useContext(ToolbarSlotContext)
  return slot ? createPortal(children, slot) : null
}
