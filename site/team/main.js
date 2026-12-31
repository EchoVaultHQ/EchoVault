import { createApp } from "vue"
import TeamShowcase from "./TeamShowcase.vue"

// The plain list in docs/index.html is the data and the no-JavaScript fallback; mounting replaces it.
const host = document.querySelector("[data-team]")
const members = [...host.querySelectorAll("a")].map((a) => ({
  url: a.href,
  name: a.querySelector("strong").textContent,
  image: a.querySelector("img").getAttribute("src"),
}))
createApp(TeamShowcase, { members }).mount(host)
