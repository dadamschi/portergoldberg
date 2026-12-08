import { defineArrayMember, defineField, defineType } from 'sanity'

/**
 * Seller's Questionnaire submissions from portergoldberg.com/seller-questionnaire.
 *
 * PRIVACY: the production dataset is public, so the website writes these with a
 * dotted _id ('sellerQuestionnaire.<uuid>'). Documents under a sub-path are never
 * returned to unauthenticated API requests — only to logged-in Studio users and
 * token-holders. Never create these with a plain (root-path) _id.
 *
 * Field names mirror lib/seller-questionnaire.ts in the Next.js app.
 * Seller answers are read-only here; agents only change status, listing and notes.
 */

const shortText = (name, title, description) =>
  defineField({ name, title, type: 'string', readOnly: true, description })

const longText = (name, title) => defineField({ name, title, type: 'text', rows: 3, readOnly: true })

const yesNo = (name, title) =>
  defineField({
    name,
    title,
    type: 'string',
    readOnly: true,
    options: { list: ['Yes', 'No'], layout: 'radio', direction: 'horizontal' },
  })

const choice = (name, title, list) =>
  defineField({
    name,
    title,
    type: 'string',
    readOnly: true,
    options: { list, layout: 'radio', direction: 'horizontal' },
  })

const section = (name, title, group, fields) =>
  defineField({
    name,
    title,
    type: 'object',
    group,
    readOnly: true,
    options: { collapsible: true, collapsed: false },
    fields,
  })

export const sellerQuestionnaire = defineType({
  name: 'sellerQuestionnaire',
  title: 'Seller Questionnaire',
  type: 'document',
  groups: [
    { name: 'review', title: 'Review', default: true },
    { name: 'seller', title: 'Seller' },
    { name: 'property', title: 'Property (1–5)' },
    { name: 'association', title: 'Association (6)' },
    { name: 'about', title: 'About (7)' },
  ],
  fields: [
    // === AGENT REVIEW (editable) ===
    defineField({
      name: 'status',
      title: 'Status',
      type: 'string',
      group: 'review',
      initialValue: 'new',
      options: {
        list: [
          { title: 'New', value: 'new' },
          { title: 'Reviewed', value: 'reviewed' },
        ],
        layout: 'radio',
        direction: 'horizontal',
      },
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'linkedListing',
      title: 'Linked listing',
      type: 'reference',
      to: [{ type: 'listing' }],
      weak: true,
      group: 'review',
      description: 'Optional. Link once the listing exists.',
    }),
    defineField({
      name: 'agentNotes',
      title: 'Agent notes',
      type: 'text',
      rows: 3,
      group: 'review',
    }),
    defineField({
      name: 'submittedAt',
      title: 'Submitted',
      type: 'datetime',
      readOnly: true,
      group: 'review',
    }),
    defineField({
      name: 'agent',
      title: 'Sent via agent link',
      type: 'string',
      readOnly: true,
      group: 'review',
      options: {
        list: [
          { title: 'Samantha Porter', value: 'samantha' },
          { title: 'Lauren Goldberg', value: 'lauren' },
        ],
      },
    }),
    defineField({
      name: 'hubspotContactId',
      title: 'HubSpot contact ID',
      type: 'string',
      readOnly: true,
      group: 'review',
    }),
    defineField({
      name: 'hubspotNoteId',
      title: 'HubSpot note ID',
      type: 'string',
      readOnly: true,
      group: 'review',
    }),
    defineField({
      name: 'syncErrors',
      title: 'Sync errors',
      type: 'array',
      of: [defineArrayMember({ type: 'string' })],
      readOnly: true,
      group: 'review',
      description: 'Problems syncing to HubSpot or emailing the team at submission time.',
      hidden: ({ value }) => !value || value.length === 0,
    }),
    defineField({
      name: 'condoDocuments',
      title: 'Condo PDFs received',
      type: 'array',
      readOnly: true,
      group: 'association',
      description: 'Files were emailed to the team as attachments and are NOT stored in Sanity (asset URLs are public).',
      of: [
        defineArrayMember({
          name: 'condoDocumentReceipt',
          type: 'object',
          fields: [
            defineField({ name: 'kind', title: 'Document', type: 'string' }),
            defineField({ name: 'filename', title: 'File name', type: 'string' }),
            defineField({ name: 'sizeBytes', title: 'Size (bytes)', type: 'number' }),
          ],
          preview: { select: { title: 'filename', subtitle: 'kind' } },
        }),
      ],
    }),

    // === SELLER ANSWERS (read-only) ===
    section('contact', 'Seller & Property', 'seller', [
      shortText('propertyAddress', 'Property address'),
      shortText('unit', 'Unit'),
      shortText('date', 'Date'),
      shortText('sellerNames', 'Seller name(s)'),
      shortText('email', 'Email'),
      shortText('phone', 'Best phone'),
      yesNo('isAssociation', 'Is the home part of a condo association or HOA?'),
    ]),
    section('propertyTaxes', '1. Property, Taxes & Utilities', 'property', [
      shortText('propertyTaxes', 'Property taxes ($)'),
      shortText('taxYear', 'Tax year'),
      shortText('pin', 'PIN (on your tax bill)'),
      yesNo('homeownersExemption', 'Homeowner’s exemption?'),
      shortText('peoplesGasAccount', 'Peoples Gas account # (for heat disclosure)', 'Sensitive — do not copy into public fields.'),
      shortText('comedAccount', 'ComEd account # (for electric disclosure)', 'Sensitive — do not copy into public fields.'),
    ]),
    section('appliances', '2. Appliances & Systems', 'property', [
      shortText('ageRefrigerator', 'Refrigerator'),
      shortText('ageOven', 'Oven'),
      shortText('ageCooktop', 'Cooktop'),
      shortText('ageHood', 'Hood'),
      shortText('ageMicrowave', 'Microwave'),
      shortText('ageDishwasher', 'Dishwasher'),
      shortText('ageBeverageCenter', 'Beverage center'),
      shortText('ageIceMachine', 'Ice machine'),
      shortText('ageWasher', 'Washer'),
      shortText('ageDryer', 'Dryer'),
      shortText('ageSteamShower', 'Steam shower'),
      shortText('ageFurnace', 'Furnace'),
      shortText('ageAirConditioning', 'Air conditioning'),
      shortText('ageHotWaterTank', 'Hot water tank'),
      shortText('ageElectrical', 'Electrical'),
      shortText('agePlumbing', 'Plumbing'),
      shortText('ageEjectorPit', 'Ejector pit'),
      shortText('ageSumpPump', 'Sump pump'),
      shortText('ageRoof', 'Roof'),
      shortText('ageWindows', 'Windows'),
      shortText('ageGarage', 'Garage'),
      shortText('hotWaterTankSize', 'Hot water tank size'),
      shortText('ampService', 'Amp service size'),
      shortText('furnaceLastService', 'Date of last furnace service'),
      yesNo('furnaceServiced', 'Furnace serviced & filters changed?'),
      yesNo('sumpBatteryBackup', 'Sump pump has battery backup?'),
    ]),
    section('features', '3. Features & Amenities', 'property', [
      yesNo('zonedHvac', 'Zoned heating/air'),
      yesNo('wiredSound', 'Wired for sound'),
      yesNo('wiredSecurity', 'Wired for security'),
      yesNo('irrigation', 'Irrigation system'),
      yesNo('garbageDisposal', 'Garbage disposal'),
      yesNo('centralVacuum', 'Central vacuum'),
      yesNo('safeInHome', 'Safe in home'),
      yesNo('snowMelt', 'Snow melt system'),
      shortText('snowMeltLocation', 'Snow melt location'),
      shortText('fireplaceType', 'Fireplace type (if any)'),
      shortText('ceilingHeights', 'Ceiling heights'),
      shortText('homeRunLocation', 'Home run location'),
      longText('securitySystemDetails', 'Security system (number of cameras, motion sensors, provider)'),
      longText('avEquipmentStaying', 'Audio/visual equipment and systems staying with the home'),
    ]),
    section('exterior', '4. Exterior & Building', 'property', [
      shortText('exteriorMaterials', 'Exterior materials'),
      shortText('lastTuckpointed', 'Last tuckpointed'),
      shortText('blockLastSealed', 'If block building: last sealed'),
      shortText('nextSealing', 'Next sealing anticipated'),
      longText('landscapingDetails', 'Landscaping service, if professionally maintained (company, services, how often)'),
    ]),
    section('parking', '5. Parking, Storage & Access', 'property', [
      choice('parking', 'Parking', ['None', 'Garage', 'Exterior']),
      shortText('parkingSpaceLocation', 'Space # & location'),
      choice('parkingType', 'Parking type', ['Assigned', 'Deeded']),
      shortText('deededParkingDetails', 'If deeded: PIN, taxes & assessments'),
      shortText('parkingRentalOptions', 'Parking rental options'),
      shortText('storageUnit', 'Storage unit #'),
    ]),
    section('association', '6. Association', 'association', [
      longText('associationContact', 'Management company or association president (name, phone, email)'),
      shortText('monthlyAssessment', 'Monthly assessment ($)'),
      shortText('assessmentIncludes', 'Assessment includes'),
      yesNo('assessSnowRemoval', 'Snow removal included in assessment?'),
      yesNo('assessLandscaping', 'Landscaping included in assessment?'),
      yesNo('assocAllowsSign', 'Association allows sign installation?'),
      yesNo('wantSign', 'If yes, would you like a sign?'),
      yesNo('petsAllowed', 'Pets allowed?'),
      shortText('petLimits', 'Pet max weight / limits'),
      yesNo('windowsCleaned', 'Windows professionally cleaned?'),
      shortText('windowCleaningFreq', 'Window cleaning: how often'),
      yesNo('specialAssessment', 'Special assessment?'),
      longText('specialAssessmentDetails', 'Special assessment: reason, amount, remaining balance'),
      shortText('totalUnits', 'Total units'),
      shortText('unitsResidential', 'Residential'),
      shortText('unitsCommercial', 'Commercial'),
      shortText('pctOwnership', 'Percentage of ownership'),
      shortText('totalRentals', 'Total rentals'),
      shortText('reserves', 'Reserves at listing ($)'),
      longText('rentalRestrictions', 'Rental restrictions'),
    ]),
    section('aboutHome', '7. About Your Home', 'about', [
      longText('improvements', 'Recent repairs or notable improvements (what, when, approximate cost)'),
      yesNo('insuranceClaims', 'Any insurance claims on the property in the past five years?'),
      longText('insuranceClaimsDetails', 'If yes, please explain'),
      longText('favoriteThings', 'What are your favorite things about your home?'),
      longText('additionalNotes', 'Additional notes'),
    ]),
  ],
  orderings: [
    { title: 'Newest first', name: 'submittedAtDesc', by: [{ field: 'submittedAt', direction: 'desc' }] },
  ],
  preview: {
    select: {
      address: 'contact.propertyAddress',
      unit: 'contact.unit',
      sellers: 'contact.sellerNames',
      status: 'status',
      submittedAt: 'submittedAt',
    },
    prepare({ address, unit, sellers, status, submittedAt }) {
      const date = submittedAt ? new Date(submittedAt).toLocaleDateString('en-US') : ''
      return {
        title: `${status === 'new' ? '● ' : ''}${address || 'Unknown address'}${unit ? `, Unit ${unit}` : ''}`,
        subtitle: [sellers, date].filter(Boolean).join(' · '),
      }
    },
  },
})
