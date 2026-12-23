"""Texts as people select them, with the kind a person would give them."""

import pytest

from app.ai.question_form import look, programming_language
from app.schemas.asks import QuestionKind as K

TWO_SUM = """1. Two Sum
Given an array of integers nums and an integer target, return indices of the two numbers such that they add up to target.
Example 1:
Input: nums = [2,7,11,15], target = 9
Output: [0,1]
Constraints:
2 <= nums.length <= 10^4"""
PYTHON = "def total(xs):\n    result = 0\n    for x in xs:\n        result += x\n    return result"
JAVA = "public class Main {\n    public static void main(String[] args) {\n        int a = 5;\n        System.out.println(a++ + ++a);\n    }\n}"
PROSE = (
    "The industrial revolution changed how goods were made. Work moved from homes into factories, and steam power replaced "
    "muscle. Towns grew quickly around the new mills, often faster than houses could be built. Wages were low at first, but "
    "goods became cheaper, and over decades most people could buy more than their parents had. Railways carried coal and "
    "cotton, and later passengers, across distances that had taken days. "
) * 3

SURE = [
    ("Who wrote Romeo and Juliet?", K.FACT),
    ("What is the capital of Australia?", K.FACT),
    ("When did India become independent?", K.FACT),
    (
        "Which layer of the OSI model does routing?\na) Transport\nb) Network\nc) Session\nd) Physical",
        K.ONE_MARK,
    ),
    ("The powerhouse of the cell is the ______.", K.ONE_MARK),
    ("Define osmosis. (1 mark)", K.ONE_MARK),
    ("What is polymorphism? [2 marks]", K.TWO_MARK),
    ("State any two properties of matter. (2M)", K.TWO_MARK),
    ("Explain the water cycle. (5 marks)", K.FIVE_MARK),
    ("Q4. Compare TCP and UDP. 5M", K.FIVE_MARK),
    ("Discuss the causes of the First World War. (10 marks)", K.TEN_MARK),
    ("Explain normalization with suitable examples (16 Marks)", K.TEN_MARK),
    (TWO_SUM, K.PROGRAMMING),
    ("Write a Java program to check whether a number is a palindrome.", K.PROGRAMMING),
    ("Implement a function that reverses a linked list and return the new head.", K.PROGRAMMING),
    ("You are given a string s. Return the longest substring without repeating characters.", K.PROGRAMMING),
    ("Write a C program to sort an array using bubble sort. (10 marks)", K.PROGRAMMING),
    (
        "Traceback (most recent call last):\n  File \"a.py\", line 3, in <module>\n    print(x)\nNameError: name 'x' is not defined",
        K.DEBUGGING,
    ),
    ('Exception in thread "main" java.lang.NullPointerException\n\tat Main.main(Main.java:5)', K.DEBUGGING),
    ("main.c:4:5: error: expected ';' before 'return'", K.DEBUGGING),
    (f"This returns 0 instead of 6. Find the mistake.\n{PYTHON}", K.DEBUGGING),
    ("Write a SQL query to find the second highest salary from the Employee table.", K.SQL),
    (
        "Table: Customers\n+----+------+\n| id | name |\n+----+------+\nFind all customers who never order anything.",
        K.SQL,
    ),
    ("Solve for x: 3x + 7 = 22", K.MATH),
    ("∫ x² dx from 0 to 3", K.MATH),
    ("A train 150 m long crosses a pole in 9 seconds. What is its speed in km/h?", K.MATH),
    ("Find the probability of getting a sum of 7 when 2 dice are rolled and 1 is known to be odd.", K.MATH),
    ("2, 6, 12, 20, 30, ?", K.LOGIC),
    (
        "Statements: All cats are dogs. Some dogs are birds.\nConclusions: Some cats are birds. Some birds are dogs.",
        K.LOGIC,
    ),
    (
        "Five friends are sitting in a row facing north. A sits to the left of B and C is between B and D. Who sits in the middle?",
        K.LOGIC,
    ),
    (PROSE, K.SUMMARY),
    (
        "La fotosíntesis es el proceso por el que las plantas convierten la luz en energía para vivir y crecer.",
        K.TRANSLATION,
    ),
    ("ஒளிச்சேர்க்கை என்பது தாவரங்கள் ஒளியை ஆற்றலாக மாற்றும் செயல்முறை ஆகும்.", K.TRANSLATION),
    (PYTHON, K.CODE_EXPLANATION),
    (f"What is the output of this program?\n{JAVA}", K.CODE_EXPLANATION),
    ("SELECT city, COUNT(*) FROM users GROUP BY city;", K.CODE_EXPLANATION),
]
OPEN = [
    "Explain how a refrigerator works.",
    "What is machine learning?",
    "Discuss the impact of social media on society.",
    "See you on Monday at the station.",
    "Our refund policy covers thirty days.",
    "What are the two houses of parliament?",
]


@pytest.mark.parametrize(("text", "kind"), SURE)
def test_the_form_tells(text: str, kind: K) -> None:
    guess = look(text)
    assert (guess.kind, guess.is_sure) == (kind, True), guess


@pytest.mark.parametrize("text", OPEN)
def test_an_open_case_is_not_decided_by_form(text: str) -> None:
    assert not look(text).is_sure


def test_words_out_of_place_do_not_decide() -> None:
    """Words that belong to a kind, in a text of another kind."""
    for text, wrong in [
        ("The program of the concert was changed at the last minute.", K.PROGRAMMING),
        ("He scored full marks and received a table lamp as a prize.", K.TEN_MARK),
        ("I have an error of judgement to confess.", K.DEBUGGING),
        ("The class was full, so we took the later one.", K.CODE_EXPLANATION),
        ("My query about the invoice was answered yesterday.", K.SQL),
    ]:
        guess = look(text)
        assert not (guess.is_sure and guess.kind is wrong), text


def test_what_the_user_reads_decides_about_translation() -> None:
    spanish = "La fotosíntesis es el proceso por el que las plantas convierten la luz en energía para vivir."
    assert look(spanish, "Spanish").kind is not K.TRANSLATION
    assert (
        look("Plants turn light into energy that they need for growing and living.", "Hindi").kind
        is not K.TRANSLATION
    )


@pytest.mark.parametrize(
    ("text", "language"),
    [
        ("Reverse a string in Python.", "Python"),
        ("Write a C++ program for binary search", "C++"),
        ("Write a C program for binary search", "C"),
        ("Do it using JavaScript", "JavaScript"),
        ("class Solution {\n    public int[] twoSum(int[] nums, int target) {", "Java"),
        ("class Solution:\n    def twoSum(self, nums, target):", "Python"),
        ("func twoSum(nums []int, target int) []int {", "Go"),
        ("function twoSum(nums: number[], target: number): number[] {", "TypeScript"),
        ('#include <stdio.h>\nint main() { printf("%d", 1); }', "C"),
        ("Reverse a linked list.", None),
        ("Go to the next page and see.", None),
    ],
)
def test_language(text: str, language: str | None) -> None:
    assert programming_language(text) == language
