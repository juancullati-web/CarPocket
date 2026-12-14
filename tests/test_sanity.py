import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

import sanity  # noqa: E402


def spec(value, **extra):
    return {"value": value, **extra}


class Review(unittest.TestCase):
    def test_a_coherent_sheet_is_not_flagged(self):
        specs = {"power": spec("385 PS"), "top_speed": spec("295 km/h"), "weight": spec("1505 kg"),
                 "zero_100": spec("0-100 km/h : 4,2 s"), "production": spec("2019–present")}
        self.assertEqual(sanity.review(specs), [])

    def test_speed_of_another_version(self):
        reasons = sanity.review({"power": spec("202 kW"), "top_speed": spec("319 km/h", from_text=True)})
        self.assertEqual(len(reasons), 1)
        self.assertIn("319 km/h", reasons[0])

    def test_power_of_a_tuning_gain(self):
        reasons = sanity.review({"power": spec("20 hp"), "weight": spec("1295 kg")})
        self.assertIn("20 ch", reasons[0])

    def test_acceleration_of_another_version(self):
        reasons = sanity.review({"power": spec("180 PS"), "weight": spec("1300 kg"), "zero_100": spec("0-100 km/h : 3,2 s")})
        self.assertIn("0 à 100", reasons[0])

    def test_epa_production_starting_with_the_list(self):
        reasons = sanity.review({"production": spec("1984–2024", source="EPA")})
        self.assertIn("1984", reasons[0])
        self.assertEqual(sanity.review({"production": spec("1984–2024")}), [])

    def test_a_corrected_field_is_no_longer_flagged(self):
        specs = {"power": spec("202 kW"), "top_speed": spec("319 km/h", corrected=True),
                 "production": spec("1984–2024", source="EPA", corrected=True)}
        self.assertEqual(sanity.review(specs), [])


if __name__ == "__main__":
    unittest.main()
