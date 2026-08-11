"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "@base-ui/react/select"
import { CheckIcon, ChevronDownIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * A picker that draws its own list.
 *
 * This replaced the native `<select>` everywhere in the app, and the reason is
 * worth stating because the native one had three good arguments behind it: it
 * posts with FormData, it is one tap on a phone, and `selectOption` drives it
 * from a spec in one line.
 *
 * None of that survives the thing a native select cannot do: **the operating
 * system draws the open list.** No stylesheet reaches it, so on Windows every
 * picker in the product dropped a square grey system menu underneath a screen
 * of soft rounded surfaces. A product cannot be half-styled at the exact moment
 * somebody is looking at it.
 *
 * What is kept from the native behaviour, deliberately:
 * - **It still posts.** `Select.Root` renders a hidden input, so a `name` on the
 *   root reaches FormData exactly the way the old `name` on the select did.
 * - **The popup is styled from the same tokens as `dropdown-menu.tsx`** — same
 *   radius, padding, shadow and hover fill. One dropdown look, one place to
 *   change it. If you restyle one of these two files, restyle the other.
 * - **The trigger is a `<button>`, which is labelable**, so `<label htmlFor>`
 *   in `Field` keeps working and so does `getByLabel` in the specs.
 *
 * What it costs: `selectOption` does not work on it — the hidden field is an
 * `<input type="hidden">`, not a `<select>`. Specs go through `chooseOption` in
 * `tests/support/fixtures.ts`, which clicks the trigger and then the option,
 * and waits for the listbox in between.
 */

function Select<Value>({ ...props }: SelectPrimitive.Root.Props<Value>) {
  return <SelectPrimitive.Root data-slot="select" {...props} />
}

function SelectGroup({ ...props }: SelectPrimitive.Group.Props) {
  return <SelectPrimitive.Group data-slot="select-group" {...props} />
}

function SelectValue({ ...props }: SelectPrimitive.Value.Props) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />
}

/**
 * The closed control.
 *
 * `size` is not decoration: the app has two shapes of picker. A `field` one
 * sits in a form beside `Input` and has to match its height and border; a
 * `pill` one sits on an expense row, carries its own colour and has to stay out
 * of the way of the number next to it.
 */
function SelectTrigger({
  className,
  children,
  size = "field",
  ...props
}: SelectPrimitive.Trigger.Props & {
  size?: "field" | "pill"
}) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        "group flex w-full cursor-pointer items-center justify-between gap-2 text-left transition-colors select-none",
        "disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50",
        size === "field" &&
          "h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        size === "pill" &&
          "h-7 rounded-full border px-2.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon
        data-slot="select-icon"
        className="shrink-0 text-muted-foreground"
      >
        <ChevronDownIcon
          className={cn(
            "transition-transform duration-150 group-data-popup-open:rotate-180",
            size === "pill" ? "size-3.5" : "size-4"
          )}
        />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

/**
 * The open list.
 *
 * `alignItemWithTrigger={false}` on purpose. Base UI defaults to the macOS
 * behaviour of laying the selected item on top of the trigger, which puts the
 * popup over the row you were reading and reads as a misplaced panel next to
 * the account menu, which drops below its trigger. Both dropdowns in this app
 * open the same way: below, offset by 8.
 */
function SelectContent({
  align = "start",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 8,
  className,
  children,
  ...props
}: SelectPrimitive.Popup.Props &
  Pick<
    SelectPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  >) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner
        className="isolate z-50 outline-none"
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        alignItemWithTrigger={false}
      >
        <SelectPrimitive.Popup
          data-slot="select-content"
          className={cn(
            "z-50 max-h-(--available-height) min-w-(--anchor-width) origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-2xl bg-popover p-2 text-popover-foreground shadow-xl shadow-foreground/10 ring-1 ring-foreground/5 duration-150 outline-none",
            "data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
            "data-open:animate-in data-open:fade-in-0 data-open:zoom-in-97 data-closed:animate-out data-closed:overflow-hidden data-closed:fade-out-0 data-closed:zoom-out-97",
            className
          )}
          {...props}
        >
          <SelectPrimitive.List data-slot="select-list">
            {children}
          </SelectPrimitive.List>
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

function SelectGroupLabel({
  className,
  ...props
}: SelectPrimitive.GroupLabel.Props) {
  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-group-label"
      className={cn(
        "px-2.5 py-1.5 text-xs font-medium text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

/**
 * One option.
 *
 * The tick sits in a reserved gutter rather than appearing on selection: a
 * checkmark that takes up space only when it is there shifts every label in the
 * list sideways as you arrow through it.
 */
function SelectItem({
  className,
  children,
  value,
  ...props
}: SelectPrimitive.Item.Props) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      value={value}
      // The option's value, in the DOM.
      //
      // A native <option> carried it, and `selectOption("editor")` in the specs
      // relied on that. Nothing here renders it — the list shows labels — so
      // without this a spec could only address an option by the words on it,
      // and every value/label pair in the app ("editor" → "Editor", "7" → "7
      // days", "no" → "Not coming") would need a lookup table in the tests.
      // `chooseOption` in tests/support/fixtures.ts reads this attribute.
      data-value={value == null ? undefined : String(value)}
      className={cn(
        "relative flex cursor-pointer items-center gap-2.5 rounded-xl py-2 pr-8 pl-2.5 text-sm outline-none transition-colors select-none",
        "data-highlighted:bg-accent data-highlighted:text-accent-foreground",
        "data-disabled:pointer-events-none data-disabled:opacity-50",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      <SelectPrimitive.ItemText data-slot="select-item-text" className="truncate">
        {children}
      </SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator
        data-slot="select-item-indicator"
        className="absolute right-2.5 flex items-center justify-center text-muted-foreground"
      >
        <CheckIcon className="size-4" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({ className, ...props }: SelectPrimitive.Separator.Props) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("-mx-1 my-1.5 h-px bg-border", className)}
      {...props}
    />
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
