// Arrow-key navigation for a role="radiogroup" made of <button role="radio"> elements.
// Moving with the keys selects (clicks) the next radio, per the ARIA radio pattern.
export function onRadioKeydown(e) {
  const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"]
  if (!keys.includes(e.key)) return
  const group = e.currentTarget.closest('[role="radiogroup"]')
  if (!group) return
  const radios = [...group.querySelectorAll('[role="radio"]:not(:disabled)')]
  if (!radios.length) return
  const current = radios.indexOf(e.currentTarget)
  let next = current
  if (e.key === "Home") next = 0
  else if (e.key === "End") next = radios.length - 1
  else if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (current + 1) % radios.length
  else next = (current - 1 + radios.length) % radios.length
  e.preventDefault()
  radios[next].focus()
  radios[next].click()
}

// Which radio is the single Tab stop: the checked one, else the first.
export function tabStop(checkedIndex, index) {
  return checkedIndex >= 0 ? (index === checkedIndex ? 0 : -1) : index === 0 ? 0 : -1
}
