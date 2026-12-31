/**
 * Strict checks on the AI extraction, before anything is written:
 * 1. Verbatim: every string must appear in the PDFs' text (compared on letters and digits only, so line
 *    breaks, hyphenation, letter-spacing and typographic quotes don't matter, but any changed word does).
 * 2. Structure: required facts present, unit counts and unit numbers consistent, image ids real.
 * Problems are collected and thrown together.
 */
import type { BrochureExtraction } from './extraction'
import { isContentImage, type PdfDocument, type PdfImage } from './pdf'

export function matchKey(text: string): string {
  // × is punctuation here like quotes and primes: pdf.js returns some fonts' × as a private-use character,
  // which the [^a-z0-9] filter drops on the PDF side too.
  return text.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '')
}

/**
 * Whether two addresses name the same building: the same street number ("1658 N. Burling" and
 * "1658 North Burling Street"), or the same text when neither has a number. The import uses it to stop a
 * brochure for another building from overwriting a property.
 */
export function sameBuilding(a: string, b: string): boolean {
  const streetNumber = (address: string) => /\d+/.exec(address)?.[0] ?? null
  const [first, second] = [streetNumber(a), streetNumber(b)]
  return first !== null || second !== null ? first === second : matchKey(a) === matchKey(b)
}

/** All text of the PDFs, as one match key. */
export function corpusKey(docs: PdfDocument[]): string {
  return docs
    .flatMap((doc) => doc.pages.map((page) => page.text))
    .map(matchKey)
    .join('|')
}

/** Every string the import copies from the PDF, with a readable path. */
function copiedStrings(data: BrochureExtraction): [string, string][] {
  const out: [string, string][] = []
  const add = (where: string, value: string | null) => {
    if (value !== null) out.push([where, value])
  }
  const b = data.building
  add('building.address', b.address)
  add('building.neighborhood', b.neighborhood)
  add('building.city', b.city)
  add('building.developer', b.developer)
  add('building.deliveryLabel', b.deliveryLabel)
  add('headline', data.headline)
  data.narrative.forEach((p, i) => add(`narrative[${i}]`, p))
  data.heroFacts.forEach((f, i) => (add(`heroFacts[${i}].value`, f.value), add(`heroFacts[${i}].label`, f.label)))
  data.atAGlance.forEach((r, i) => (add(`atAGlance[${i}].label`, r.label), add(`atAGlance[${i}].value`, r.value)))
  add('pricingNote', data.pricingNote)
  data.residenceTypes.forEach((t, i) => {
    add(`residenceTypes[${i}].printedName`, t.printedName)
    add(`residenceTypes[${i}].beds`, t.beds)
    add(`residenceTypes[${i}].baths`, t.baths)
    add(`residenceTypes[${i}].outdoorSpace`, t.outdoorSpace)
    add(`residenceTypes[${i}].summary`, t.summary)
    add(`residenceTypes[${i}].note`, t.note)
  })
  data.units.forEach((u) => {
    add(`units[${u.unitNumber}].unitNumber`, u.unitNumber)
    u.rooms.forEach((r, i) => (add(`units[${u.unitNumber}].rooms[${i}].name`, r.name), add(`units[${u.unitNumber}].rooms[${i}].dimensions`, r.dimensions)))
  })
  data.featureGroups.forEach((g, i) => {
    add(`featureGroups[${i}].title`, g.title)
    g.items.forEach((item, j) => add(`featureGroups[${i}].items[${j}]`, item))
  })
  add('featuresNote', data.featuresNote)
  data.interiorHighlights.forEach((h, i) => (add(`interiorHighlights[${i}].title`, h.title), add(`interiorHighlights[${i}].text`, h.text)))
  add('galleryNote', data.galleryNote)
  data.gallery.forEach((g, i) => add(`gallery[${i}].caption`, g.caption))
  const n = data.neighborhood
  add('neighborhood.heading', n.heading)
  add('neighborhood.intro', n.intro)
  add('neighborhood.mapCredit', n.mapCredit)
  n.legend.forEach((group, i) => {
    add(`neighborhood.legend[${i}].title`, group.title)
    group.places.forEach((place, j) => add(`neighborhood.legend[${i}].places[${j}]`, `${place.number} ${place.name}`))
  })
  data.developerSection.paragraphs.forEach((p, i) => add(`developerSection.paragraphs[${i}]`, p))
  data.developerSection.stats.forEach((s, i) => (add(`developerSection.stats[${i}].value`, s.value), add(`developerSection.stats[${i}].label`, s.label)))
  data.agents.forEach((a, i) => {
    add(`agents[${i}].name`, a.name)
    add(`agents[${i}].phone`, a.phone)
    add(`agents[${i}].email`, a.email)
  })
  add('disclaimer', data.disclaimer)
  return out
}

/** Strings the PDFs don't contain. A legend place is checked as "number name", then name alone. */
export function unverifiedStrings(data: BrochureExtraction, docs: PdfDocument[]): string[] {
  const corpus = corpusKey(docs)
  return copiedStrings(data)
    .filter(([where, value]) => {
      const key = matchKey(value)
      if (key === '') return false
      if (corpus.includes(key)) return false
      if (where.includes('.places[')) return !corpus.includes(matchKey(value.replace(/^\d+\s+/, '')))
      return true
    })
    .map(([where, value]) => `${where}: ${JSON.stringify(value)} is not in the PDF text`)
}

export function structureProblems(data: BrochureExtraction, images: PdfImage[]): string[] {
  const problems: string[] = []
  const byId = new Map(images.map((image) => [image.id, image]))
  const checkImage = (where: string, id: string) => {
    const image = byId.get(id)
    if (!image) problems.push(`${where}: image id "${id}" does not exist`)
    else if (!isContentImage(image)) problems.push(`${where}: image "${id}" is a banner or icon, not a photo`)
  }

  if (/[,\d]/.test(data.building.city)) problems.push(`City "${data.building.city}" should be the city name only`)
  const address = data.building.address
  if (/[a-z]/i.test(address) && address === address.toUpperCase()) {
    problems.push(`Address "${address}" is in capitals (a page footer); it should be written as the body copy prints it`)
  }
  const numbers = data.units.map((unit) => unit.unitNumber)
  if (numbers.length === 0) problems.push('No units were found')
  if (new Set(numbers).size !== numbers.length) problems.push(`Duplicate unit numbers: ${numbers.join(', ')}`)
  if (data.building.totalResidences !== numbers.length) {
    problems.push(`The brochure says ${data.building.totalResidences} residences, but ${numbers.length} units were found (${numbers.join(', ')})`)
  }
  for (const unit of data.units) {
    if (unit.rooms.length === 0) problems.push(`Unit ${unit.unitNumber} has no room table`)
    if (!unit.floorPlanImageId) problems.push(`Unit ${unit.unitNumber} has no floor plan image`)
    else checkImage(`units[${unit.unitNumber}].floorPlanImageId`, unit.floorPlanImageId)
    const types = data.residenceTypes.filter((type) => type.unitNumbers.includes(unit.unitNumber))
    if (types.length !== 1) problems.push(`Unit ${unit.unitNumber} is in ${types.length} residence types (expected 1)`)
  }
  for (const type of data.residenceTypes) {
    for (const number of type.unitNumbers) {
      if (!numbers.includes(number)) problems.push(`Residence type ${type.type} lists unit ${number}, which has no room table`)
    }
    if (data.residenceTypes.filter((other) => other.type === type.type).length > 1) {
      problems.push(`Residence type ${type.type} appears more than once`)
    }
  }

  checkImage('heroImageId', data.heroImageId)
  if (data.neighborhood.mapImageId) checkImage('neighborhood.mapImageId', data.neighborhood.mapImageId)
  if (data.neighborhood.legend.length > 0 && !data.neighborhood.mapImageId) problems.push('A map legend was found but no map image')
  const galleryIds = data.gallery.map((item) => item.imageId)
  if (new Set(galleryIds).size !== galleryIds.length) problems.push(`Gallery repeats an image: ${galleryIds.join(', ')}`)
  data.gallery.forEach((item, index) => checkImage(`gallery[${index}].imageId`, item.imageId))

  const legendNumbers = data.neighborhood.legend.flatMap((group) => group.places.map((place) => place.number))
  if (new Set(legendNumbers).size !== legendNumbers.length) problems.push(`Map legend repeats a number: ${legendNumbers.join(', ')}`)

  if (data.agents.length === 0) problems.push('No listing agents were found')
  for (const agent of data.agents) {
    if (!/^[^@\s]+@[^@\s]+\.[a-z]+$/i.test(agent.email)) problems.push(`Agent ${agent.name} has an invalid email "${agent.email}"`)
    if (agent.phone.replace(/\D/g, '').length < 10) problems.push(`Agent ${agent.name} has an invalid phone "${agent.phone}"`)
  }
  const titles = data.featureGroups.map((group) => group.title.toLowerCase())
  if (new Set(titles).size !== titles.length) problems.push(`Feature groups repeat a title: ${titles.join(', ')}`)
  return problems
}
