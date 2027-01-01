export interface DataQualityColumn<Row> {
  key: string
  label: string
  defaultVisible?: boolean
  value: (row: Row) => string | number | null | undefined
  link?: (row: Row) => string | null
}
