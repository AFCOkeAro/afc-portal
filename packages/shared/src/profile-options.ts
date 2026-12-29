/**
 * Membership profile vocabulary (AFC-1355).
 *
 * One source for the public membership form, the portal person form and the
 * profile display. The board asked for the education ladder and a Nigerian
 * tertiary-institution picker; the list is deliberately a datalist (type to
 * filter) with an explicit "Other" so an unlisted accredited institution is
 * never blocked.
 */

export const MARITAL_STATUSES = [
  'single',
  'married',
  'widowed',
  'divorced',
  'separated',
] as const

export type MaritalStatus = (typeof MARITAL_STATUSES)[number]

export const MARITAL_STATUS_LABELS: Record<MaritalStatus, string> = {
  single: 'Single',
  married: 'Married',
  widowed: 'Widowed',
  divorced: 'Divorced',
  separated: 'Separated',
}

export const EDUCATION_LEVELS = [
  'none',
  'primary',
  'secondary',
  'post_secondary',
  'undergraduate',
  'post_tertiary',
] as const

export type EducationLevel = (typeof EDUCATION_LEVELS)[number]

export const EDUCATION_LEVEL_LABELS: Record<EducationLevel, string> = {
  none: 'None',
  primary: 'Primary',
  secondary: 'Secondary',
  post_secondary: 'Post Secondary',
  undergraduate: 'Undergraduate',
  post_tertiary: 'Post Tertiary',
}

export const PRIMARY_LEVELS = [
  'basic_1',
  'basic_2',
  'basic_3',
  'basic_4',
  'basic_5',
  'basic_6',
  'basic_7',
  'basic_8',
  'basic_9',
] as const
export type PrimaryLevel = (typeof PRIMARY_LEVELS)[number]
export const PRIMARY_LEVEL_LABELS: Record<PrimaryLevel, string> = {
  basic_1: 'Basic 1',
  basic_2: 'Basic 2',
  basic_3: 'Basic 3',
  basic_4: 'Basic 4',
  basic_5: 'Basic 5',
  basic_6: 'Basic 6',
  basic_7: 'Basic 7',
  basic_8: 'Basic 8',
  basic_9: 'Basic 9',
}

export const SECONDARY_LEVELS = [
  'upper_basic_1',
  'upper_basic_2',
  'upper_basic_3',
] as const
export type SecondaryLevel = (typeof SECONDARY_LEVELS)[number]
export const SECONDARY_LEVEL_LABELS: Record<SecondaryLevel, string> = {
  upper_basic_1: 'Upper Basic 1',
  upper_basic_2: 'Upper Basic 2',
  upper_basic_3: 'Upper Basic 3',
}

export const SECONDARY_DEPARTMENTS = ['art', 'commercial', 'science'] as const
export type SecondaryDepartment = (typeof SECONDARY_DEPARTMENTS)[number]
export const SECONDARY_DEPARTMENT_LABELS: Record<SecondaryDepartment, string> = {
  art: 'Art',
  commercial: 'Commercial',
  science: 'Science',
}

export const POST_SECONDARY_STATUSES = [
  'awaiting_result',
  'processing_admission',
] as const
export type PostSecondaryStatus = (typeof POST_SECONDARY_STATUSES)[number]
export const POST_SECONDARY_STATUS_LABELS: Record<PostSecondaryStatus, string> = {
  awaiting_result: 'Awaiting result',
  processing_admission: 'Processing admission',
}

export const POST_SECONDARY_LEVELS = ['nd_1', 'nd_2', 'hnd_1', 'hnd_2'] as const
export type PostSecondaryLevel = (typeof POST_SECONDARY_LEVELS)[number]
export const POST_SECONDARY_LEVEL_LABELS: Record<PostSecondaryLevel, string> = {
  nd_1: 'ND 1',
  nd_2: 'ND 2',
  hnd_1: 'HND 1',
  hnd_2: 'HND 2',
}

export const SUNDAY_SCHOOL_CLASSES = [
  'nursery',
  'elementary',
  'junior',
  'senior',
] as const
export type SundaySchoolClassKey = (typeof SUNDAY_SCHOOL_CLASSES)[number]
export const SUNDAY_SCHOOL_CLASS_LABELS: Record<SundaySchoolClassKey, string> = {
  nursery: 'Nursery',
  elementary: 'Elementary',
  junior: 'Junior',
  senior: 'Senior',
}

export const UNDERGRADUATE_LEVELS = ['100', '200', '300', '400', '500', '600'] as const
export type UndergraduateLevel = (typeof UNDERGRADUATE_LEVELS)[number]

export const POST_TERTIARY_STATUSES = [
  'graduated',
  'nysc_awaiting',
  'nysc_serving',
  'postgraduate',
] as const
export type PostTertiaryStatus = (typeof POST_TERTIARY_STATUSES)[number]
export const POST_TERTIARY_STATUS_LABELS: Record<PostTertiaryStatus, string> = {
  graduated: 'Graduated',
  nysc_awaiting: 'NYSC awaiting call-up',
  nysc_serving: 'NYSC serving corps member',
  postgraduate: 'Post-graduate student',
}

export const MEMBER_ORIGINS = ['member', 'other_area', 'visitor'] as const
export type MemberOrigin = (typeof MEMBER_ORIGINS)[number]
export const MEMBER_ORIGIN_LABELS: Record<MemberOrigin, string> = {
  member: 'Member of this area',
  other_area: 'Member of another area',
  visitor: 'Visitor',
}

/**
 * Nigerian tertiary institutions offered by the form. The list covers the
 * federal/state universities, major private universities and the polytechnics
 * the youth team most often sees; "Other" handles the long tail rather than
 * pretending this is an exhaustive accreditation register.
 */
export const NIGERIAN_INSTITUTIONS = [
  'Abia State University, Uturu',
  'Abubakar Tafawa Balewa University, Bauchi',
  'Ahmadu Bello University, Zaria',
  'Air Force Institute of Technology, Kaduna',
  'Akwa Ibom State University, Mkpat Enin',
  'Alex Ekwueme Federal University, Ndufu-Alike',
  'Ambrose Alli University, Ekpoma',
  'Anambra State University, Uli',
  'Auchi Polytechnic, Auchi',
  'Bayero University, Kano',
  'Bells University of Technology, Ota',
  'Benue State University, Makurdi',
  'Bingham University, Karu',
  'Bowen University, Iwo',
  'Caleb University, Imota',
  'Chukwuemeka Odumegwu Ojukwu University, Uli',
  'Covenant University, Ota',
  'Crawford University, Igbesa',
  'Cross River State University of Technology, Calabar',
  'Delta State University, Abraka',
  'Delta State Polytechnic, Otefe-Oghara',
  'Ebonyi State University, Abakaliki',
  'Ekiti State University, Ado-Ekiti',
  'Elizade University, Ilara-Mokin',
  'Enugu State University of Science and Technology, Enugu',
  'Federal Polytechnic, Ado-Ekiti',
  'Federal Polytechnic, Bauchi',
  'Federal Polytechnic, Bida',
  'Federal Polytechnic, Ede',
  'Federal Polytechnic, Idah',
  'Federal Polytechnic, Ilaro',
  'Federal Polytechnic, Kaduna',
  'Federal Polytechnic, Nekede',
  'Federal Polytechnic, Offa',
  'Federal Polytechnic, Oko',
  'Federal University of Agriculture, Abeokuta',
  'Federal University of Agriculture, Makurdi',
  'Federal University of Technology, Akure',
  'Federal University of Technology, Minna',
  'Federal University of Technology, Owerri',
  'Federal University, Birnin Kebbi',
  'Federal University, Dutse',
  'Federal University, Dutsin-Ma',
  'Federal University, Gashua',
  'Federal University, Gusau',
  'Federal University, Kafanchan',
  'Federal University, Kashere',
  'Federal University, Lafia',
  'Federal University, Lokoja',
  'Federal University, Ndifreke',
  'Federal University, Otuoke',
  'Federal University, Oye-Ekiti',
  'Federal University, Wukari',
  'Federal University, Yola',
  'Federal University of Health Sciences, Otukpo',
  'First Technical University, Ibadan',
  'Fountain University, Osogbo',
  'Godfrey Okoye University, Enugu',
  'Gregory University, Uturu',
  'Hallmark University, Ijebu-Itele',
  'Ibrahim Badamasi Babangida University, Lapai',
  'Ignatius Ajuru University of Education, Port Harcourt',
  'Imo State University, Owerri',
  'Joseph Ayo Babalola University, Ikeji-Arakeji',
  'Kaduna State University, Kaduna',
  'Kano University of Science and Technology, Wudil',
  'Katsina University, Katsina',
  'Kebbi State University of Science and Technology, Aliero',
  'Kogi State University, Anyigba',
  'Kwara State University, Malete',
  'Kwara State Polytechnic, Ilorin',
  'Ladoke Akintola University of Technology, Ogbomoso',
  'Lagos State University, Ojo',
  'Lagos State University of Education, Ijanikin',
  'Lagos State University of Science and Technology, Ikorodu',
  'Lagos State Polytechnic, Ikorodu',
  'Lead City University, Ibadan',
  'Michael Okpara University of Agriculture, Umudike',
  'Modibbo Adama University, Yola',
  'Moshood Abiola Polytechnic, Abeokuta',
  'Nasarawa State University, Keffi',
  'National Open University of Nigeria, Abuja',
  'Niger Delta University, Wilberforce Island',
  'Nigerian Army University, Biu',
  'Nigerian Defence Academy, Kaduna',
  'Nigerian Maritime University, Okerenkoko',
  'Nnamdi Azikiwe University, Awka',
  'Novena University, Ogume',
  'Obafemi Awolowo University, Ile-Ife',
  'Olabisi Onabanjo University, Ago-Iwoye',
  'Ondo State University of Science and Technology, Okitipupa',
  'Osun State University, Osogbo',
  'Osun State Polytechnic, Iree',
  'Pan-Atlantic University, Lagos',
  'Plateau State University, Bokkos',
  'Port Harcourt Polytechnic, Port Harcourt',
  'Redeemer’s University, Ede',
  'Rivers State University, Port Harcourt',
  'Sokoto State University, Sokoto',
  'Tai Solarin University of Education, Ijagun',
  'Taraba State University, Jalingo',
  'The Polytechnic, Ibadan',
  'University of Abuja, Abuja',
  'University of Agriculture and Environmental Sciences, Umuagwo',
  'University of Benin, Benin City',
  'University of Calabar, Calabar',
  'University of Ibadan, Ibadan',
  'University of Ilorin, Ilorin',
  'University of Jos, Jos',
  'University of Lagos, Akoka',
  'University of Maiduguri, Maiduguri',
  'University of Nigeria, Nsukka',
  'University of Port Harcourt, Choba',
  'University of Uyo, Uyo',
  'Usmanu Danfodiyo University, Sokoto',
  'Veritas University, Abuja',
  'Yaba College of Technology, Lagos',
  'Yobe State University, Damaturu',
  'Zamfara State University, Talata Mafara',
  'Other',
] as const
