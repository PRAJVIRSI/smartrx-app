Feature: SmartRx Prescription Validation API Contract & Boundary Checks

  Background:
    * url 'http://localhost:8080'
    * header Content-Type = 'application/json'

  Scenario Outline: Validate prescription quantity and days supply rules
    Given path '/api/v1/rx/validate'
    And request { prescribedQuantity: <prescribed>, txQuantity: <tx>, daysSupply: <days> }
    When method post
    Then status <expectedStatus>
    And match response.passed == <expectedPassed>

    Examples:
      | prescribed | tx | days | expectedStatus | expectedPassed |
      | 90         | 30 | 30   | 200            | true           |
      | 30         | 30 | 101  | 422            | false          |
      | 30         | 45 | 30   | 422            | false          |
      | 0          | 10 | 10   | 422            | false          |